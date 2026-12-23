import { Engine } from "./engine";
import type { Edit } from "./json/edit";
import { applyPatches, invertPatches, mapOffset, type Patch } from "./json/patches";
import type { PathSegment } from "./json/paths";
import type { Detail, FindResult, Hint, Summary } from "./json/session";
import type { Fix } from "./json/mend";
import { inEnglish, type Said } from "./json/said";
import type { Indent } from "./json/write";
import { EngineError } from "./protocol";

/** Which part of the page caused a change or made a choice. It does not have to be told about it again. */
export type Origin = "text" | "tree" | "map" | "table" | "path" | "find" | "tool" | "load" | "history";

export interface Change {
  patches: readonly Patch[];
  origin: Origin;
}

export interface Finding {
  typed: string;
  result: FindResult | null;
  /** Which of the found values is shown right now, -1 for none yet. */
  at: number;
}

export interface DocState {
  /** Grows with every change of the text. */
  version: number;
  length: number;
  name: string;
  /** What is known about the text. Belongs to an older version while `reading` is true. */
  summary: Summary | null;
  reading: boolean;
  /** Something that takes longer than a moment: somebody has to hear that it goes on. */
  slow: "reading" | "changing" | null;
  selection: Detail | null;
  /** Who made the selection. The number grows each time, also when the same value is chosen again. */
  chosen: { by: Origin; count: number };
  /** Visible rows of the tree, and a number that grows when branches open or close. */
  rows: number;
  folds: number;
  limited: boolean;
  finding: Finding | null;
  /** What Undo and Redo would do, or null. */
  undo: string | null;
  redo: string | null;
  /** Somebody opened a document of their own, or changed one: worth keeping. */
  touched: boolean;
}

interface Meta {
  name: string;
  hint: Hint;
  /** Line breaks of the file, so that it is saved the way it came. */
  windows: boolean;
  /** The text as it was opened, for looking at what was changed since then. */
  opened: string;
}

const NEW: Meta = { name: "", hint: "auto", windows: false, opened: "" };

interface Step {
  forward: Patch[];
  back: Patch[];
  label: string;
  /** Changes with the same key flow into one step while they follow each other closely. */
  key: string | null;
  time: number;
  before: Meta;
  after: Meta;
  selectBefore: number;
  selectAfter: number;
}

/** Half a word is a broken document. Only a pause makes it worth telling. */
const PATIENCE = 700;
/** After so many milliseconds something is slow. */
const MOMENT = 300;
const MOST_STEPS = 400;
/** Characters that all steps together may keep. */
const MOST_KEPT = 120_000_000;

const weigh = (step: Step) => [...step.forward, ...step.back].reduce((sum, patch) => sum + patch.insert.length, 0);

/** Two small changes that touch each other as one, or null. `text` is the text between the two. */
function join(text: string, step: Step, next: Patch): { forward: Patch; back: Patch } | null {
  if (step.forward.length !== 1) return null;
  const [first] = step.forward;
  const [back] = step.back;
  const end = first.from + first.insert.length;
  if (next.from > end || next.to < first.from) return null;
  const from = Math.min(first.from, next.from);
  const removed = text.slice(next.from, Math.max(next.from, first.from)) + back.insert + text.slice(end, Math.max(end, next.to));
  const insert = first.insert.slice(0, Math.max(0, next.from - first.from)) + next.insert + first.insert.slice(Math.max(0, next.to - first.from));
  return { forward: { from, to: from + removed.length, insert }, back: { from, to: from + insert.length, insert: removed } };
}

/**
 * The open document: its text, what is selected, what was found, and every step back.
 * Editor, tree, map and table only show this and send their changes here, so they can never disagree.
 */
export class JsonDocument {
  text = "";
  meta: Meta = NEW;
  readonly engine = new Engine();
  private state: DocState = {
    version: 0,
    length: 0,
    name: "",
    summary: null,
    reading: false,
    slow: null,
    selection: null,
    chosen: { by: "load", count: 0 },
    rows: 0,
    folds: 0,
    limited: false,
    finding: null,
    undo: null,
    redo: null,
    touched: false,
  };
  private past: Step[] = [];
  private future: Step[] = [];
  private kept = 0;
  /** Where the selected entry starts in the text. */
  private at = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private clock: ReturnType<typeof setTimeout> | null = null;
  private current: Promise<void> = Promise.resolve();
  private choice = 0;
  private search = 0;
  private turn = 0;
  /** Who changed the text last, for everybody who follows the selection. */
  private announce: Origin | null = null;
  private listeners = new Set<() => void>();
  private watchers = new Set<(change: Change) => void>();
  /** The last changes, to follow a place in the text from an older version to now. */
  private trail: { version: number; patches: readonly Patch[] }[] = [];

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;

  /** Hear about every change of the text, with its patches. */
  watch(watcher: (change: Change) => void) {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }

  private set(next: Partial<DocState>) {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  /** From now on something is going on. When it takes longer than a moment, the page says so. */
  private start(what: "reading" | "changing") {
    if (this.clock) clearTimeout(this.clock);
    this.clock = setTimeout(() => {
      this.clock = null;
      this.set({ slow: what });
    }, MOMENT);
  }

  /** Another document is being read. What is known about the one before must not stand under its name. */
  private startOver() {
    this.done();
    // Here on the page the answers are there before the next picture.
    if (!this.engine.near) this.set({ slow: "reading", summary: null, selection: null, rows: 0 });
  }

  private done(): null {
    if (this.clock) clearTimeout(this.clock);
    this.clock = null;
    return null;
  }

  /** Work out a change. When that takes a while, the page says so. */
  async working<T>(work: () => Promise<T>): Promise<T> {
    this.start("changing");
    try {
      return await work();
    } finally {
      this.done();
      // The change itself comes right behind this and has to be read. The page goes on saying so without a gap.
      setTimeout(() => {
        if (this.state.slow === "changing" && !this.state.reading && !this.clock) this.set({ slow: null });
      });
    }
  }

  // ---- opening ----

  /** A first document that is there from the start, before anything is drawn. Has to be small. */
  begin(text: string, meta: Partial<Meta>, path: PathSegment[]): this {
    this.text = text;
    this.meta = { ...NEW, ...meta, opened: text };
    void this.engine.open(text, this.meta.hint, 1);
    const summary = this.engine.now("summary");
    const selection = this.engine.now("detail", { path }) ?? this.engine.now("detail", { node: 0 });
    const shown = selection ? this.engine.now("reveal", { node: selection.node }) : null;
    this.at = selection?.from ?? 0;
    this.state = { ...this.state, version: 1, length: text.length, name: this.meta.name, summary, selection, rows: shown?.total ?? summary.rows };
    return this;
  }

  /** Open another text. The one before is one Undo away, unless this is a fresh start. A sample is nobody's work until it is changed. */
  load(raw: string, options: { name: string; hint?: Hint; label: string; path?: PathSegment[]; offset?: number; fresh?: boolean; sample?: boolean }): void {
    const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const before = this.meta;
    const selectBefore = this.at;
    const old = this.text;
    this.meta = { name: options.name, hint: options.hint ?? "auto", windows: raw.includes("\r\n"), opened: text };
    const forward = [{ from: 0, to: old.length, insert: text }];
    const back = [{ from: 0, to: text.length, insert: old }];
    this.future = [];
    if (options.fresh) this.past = [];
    else this.remember({ forward, back, label: options.label, key: null, time: 0, before, after: this.meta, selectBefore, selectAfter: options.offset ?? 0 });
    this.replace(text, options.offset ?? 0, !options.fresh && !options.sample, options.path);
  }

  /** A made-up document of many megabytes, written on this device. */
  async loadLarge(megabytes: number, name: string, label: string, fresh = false): Promise<void> {
    const version = this.state.version + 1;
    await this.engine.sample(megabytes, version);
    const text = await this.engine.ask("whole");
    if (this.state.version + 1 !== version) return;
    const old = this.text;
    const before = this.meta;
    this.meta = { name, hint: "json", windows: false, opened: text };
    this.future = [];
    if (!fresh) this.remember({ forward: [{ from: 0, to: old.length, insert: text }], back: [{ from: 0, to: text.length, insert: old }], label, key: null, time: 0, before, after: this.meta, selectBefore: this.at, selectAfter: 0 });
    this.text = text;
    this.at = 0;
    this.trail = [];
    this.announce = "load";
    this.tell([{ from: 0, to: old.length, insert: text }], "load");
    this.startOver();
    this.set({ version, length: text.length, name, reading: true, touched: false, finding: null, ...this.steps() });
    this.plan(0);
    await this.settled();
  }

  private replace(text: string, at: number, touched: boolean, path?: PathSegment[]) {
    const old = this.text;
    const version = this.state.version + 1;
    this.text = text;
    this.at = at;
    this.trail = [];
    this.engine.open(text, this.meta.hint, version).catch(() => undefined);
    this.announce = "load";
    this.tell([{ from: 0, to: old.length, insert: text }], "load");
    this.startOver();
    this.set({ version, length: text.length, name: this.meta.name, reading: true, touched, finding: null, ...this.steps() });
    this.plan(0, path);
  }

  private tell(patches: readonly Patch[], origin: Origin) {
    for (const watcher of this.watchers) watcher({ patches, origin });
  }

  private steps(): Pick<DocState, "undo" | "redo"> {
    return { undo: this.past.at(-1)?.label ?? null, redo: this.future.at(-1)?.label ?? null };
  }

  private remember(step: Step) {
    this.past.push(step);
    this.kept += weigh(step);
    while (this.past.length > MOST_STEPS || (this.kept > MOST_KEPT && this.past.length > 1)) {
      const [oldest] = this.past.splice(0, 1);
      this.kept -= weigh(oldest);
    }
  }

  // ---- changing ----

  /** Change the text. Everything that shows it hears about it, and it becomes one step back. */
  apply(patches: Patch[], options: { origin: Origin; label: string; plan?: number; key?: string; select?: number; meta?: Partial<Meta> }): void {
    if (!patches.length) return;
    const { origin, label, plan, key = null } = options;
    const text = this.text;
    const before = this.meta;
    if (options.meta) this.meta = { ...this.meta, ...options.meta };
    const select = options.select ?? this.follow(patches);
    const last = this.past.at(-1);
    const time = Date.now();
    this.future = [];
    const joined = last && key !== null && last.key === key && time - last.time < 900 && patches.length === 1 ? join(text, last, patches[0]) : null;
    if (last && joined) {
      this.kept -= weigh(last);
      last.forward = [joined.forward];
      last.back = [joined.back];
      last.time = time;
      last.selectAfter = select;
      this.kept += weigh(last);
    } else this.remember({ forward: patches, back: invertPatches(text, patches), label, key, time, before, after: this.meta, selectBefore: this.at, selectAfter: select });
    this.commit(patches, origin, select, plan);
  }

  /** Where the selection is after a change. Next to the change when the value itself is gone. */
  private follow(patches: readonly Patch[]): number {
    const at = mapOffset(patches, this.at);
    return at >= 0 ? at : patches[0].from;
  }

  private commit(patches: readonly Patch[], origin: Origin, select: number, plan?: number) {
    const version = this.state.version + 1;
    this.text = applyPatches(this.text, patches);
    this.at = select;
    this.trail.push({ version, patches });
    if (this.trail.length > 100) this.trail.shift();
    if (this.engine.near && this.text.length > 1_500_000) this.engine.open(this.text, this.meta.hint, version).catch(() => undefined);
    else this.engine.ask("change", plan === undefined ? { patches: [...patches], version } : { plan, version }).catch(() => undefined);
    if (origin !== "text") this.announce = origin;
    this.tell(patches, origin);
    // Whoever types sees the text itself, and does not want to be told at every pause.
    if (origin !== "text") this.start("reading");
    this.set({ version, length: this.text.length, name: this.meta.name, reading: true, touched: true, ...this.steps() });
    // Reading a long text again after every key would make typing slow.
    if (origin !== "text") this.plan(0);
    else this.plan(this.text.length < 60_000 ? 0 : this.text.length < 2_000_000 ? 140 : 450, undefined, true);
  }

  undo(): string | null {
    const step = this.past.pop();
    if (!step) return null;
    this.kept -= weigh(step);
    this.future.push(step);
    this.meta = step.before;
    this.walk(step.back, step.selectBefore);
    return step.label;
  }

  redo(): string | null {
    const step = this.future.pop();
    if (!step) return null;
    this.past.push(step);
    this.kept += weigh(step);
    this.meta = step.after;
    this.walk(step.forward, step.selectAfter);
    return step.label;
  }

  private walk(patches: Patch[], select: number) {
    // Typing after an Undo starts a new step.
    const last = this.past.at(-1);
    if (last) last.key = null;
    const [only] = patches;
    if (patches.length === 1 && only.from === 0 && only.to === this.text.length) this.replaceAll(only.insert, select);
    else this.commit(patches, "history", select);
  }

  private replaceAll(text: string, select: number) {
    const { finding } = this.state;
    this.replace(text, select, true);
    this.announce = "history";
    this.set({ finding });
  }

  /** Another name for the file. The text stays as it is, so there is nothing to undo. */
  rename(name: string): void {
    this.meta = { ...this.meta, name };
    this.set({ name, touched: true });
  }

  /** Change one value from the tree, the map or the table. Resolves when everything shows it. */
  async edit(make: (node: number) => Edit, options: { origin: Origin; label: string; key?: string }): Promise<void> {
    await this.settled();
    const node = this.state.selection?.node ?? 0;
    const { version } = this.state;
    const { plan, patches, select } = await this.working(() => this.engine.ask("edit", make(node)));
    if (version !== this.state.version) return;
    this.apply(patches, { ...options, plan, select });
    await this.settled();
  }

  async reformat(indent: Indent, sort: boolean, label: string): Promise<boolean> {
    await this.settled();
    const { version } = this.state;
    const { plan, patches } = await this.working(() => this.engine.ask("reformat", { indent, sort }));
    if (version !== this.state.version) return false;
    if (!patches.length) return false;
    // Everything moves: stay with the value that is selected now.
    const path = this.state.selection?.path;
    this.apply(patches, { origin: "tool", label, plan, select: 0 });
    this.plan(0, path);
    await this.settled();
    return true;
  }

  async relist(to: "lines" | "list", label: string): Promise<void> {
    await this.settled();
    const { version } = this.state;
    const { plan, patches } = await this.working(() => this.engine.ask("relist", { to }));
    if (version !== this.state.version) return;
    const path = this.state.selection?.path;
    const name = this.meta.name.replace(/\.(jsonl|ndjson|json)$/i, "") || "document";
    this.apply(patches, { origin: "tool", label, plan, select: 0, meta: { hint: to === "lines" ? "lines" : "auto", name: `${name}.${to === "lines" ? "jsonl" : "json"}` } });
    this.plan(0, path);
    await this.settled();
  }

  async mend(label: string): Promise<Fix[]> {
    await this.settled();
    const { version } = this.state;
    const { plan, patches, select, fixes, lines } = await this.working(() => this.engine.ask("mend"));
    if (version !== this.state.version) return [];
    this.apply(patches, { origin: "tool", label, plan, select, meta: { hint: lines ? "lines" : "json", name: lines ? this.meta.name : this.meta.name.replace(/\.(jsonc|json5|jsonl|ndjson)$/i, ".json") } });
    await this.settled();
    return fixes;
  }

  /** The text as the file had it. */
  fileText(): string {
    return this.meta.windows ? this.text.replaceAll("\n", "\r\n") : this.text;
  }

  // ---- reading ----

  /** Have the text read again soon, or at once. */
  private plan(delay: number, path?: PathSegment[], typing = false) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const start = () => {
      this.timer = null;
      this.current = this.read(path, typing);
    };
    if (delay) this.timer = setTimeout(start, delay);
    else start();
  }

  /** Resolves once everything that is shown belongs to the text as it is now. */
  async settled(): Promise<void> {
    for (let tries = 0; tries < 50; tries++) {
      if (this.timer) this.plan(0);
      const { current } = this;
      await current;
      if (current === this.current && !this.timer) return;
    }
  }

  private async read(path?: PathSegment[], typing = false): Promise<void> {
    const { version } = this.state;
    const mine = ++this.turn;
    // Another change, or another wish for the same text, came in between.
    const late = () => mine !== this.turn || version !== this.state.version;
    try {
      const summary = await this.engine.ask("summary");
      if (late()) return;
      if (typing && summary.faultCount && !this.state.summary?.faultCount) {
        this.plan(PATIENCE, path);
        return;
      }
      let selection = summary.values ? ((path ? await this.engine.ask("detail", { path }) : null) ?? (await this.engine.ask("detail", { offset: this.at }))) : null;
      let { rows } = summary;
      if (selection && selection.row < 0) {
        const shown = await this.engine.ask("reveal", { node: selection.node });
        selection = { ...selection, row: shown.row };
        rows = shown.total;
      }
      if (late()) return;
      if (selection) this.at = selection.from;
      this.choice++;
      const { announce } = this;
      this.announce = null;
      this.set({ summary, selection, reading: false, slow: this.done(), rows, folds: this.state.folds + 1, limited: false, chosen: announce ? { by: announce, count: this.state.chosen.count + 1 } : this.state.chosen });
      const { finding } = this.state;
      if (finding) await this.find(finding.typed, true);
    } catch (error) {
      if (late()) return;
      const said = error instanceof EngineError ? error.trouble.said : { key: "Something went wrong." };
      this.set({ reading: false, slow: this.done(), selection: null, rows: 0, summary: failed(this.state.version, this.text.length, said) });
    }
  }

  // ---- choosing ----

  /** Where a place of an older version is now, or -1. */
  private now(offset: number, version: number): number {
    let at = offset;
    for (const step of this.trail) {
      if (step.version <= version) continue;
      at = mapOffset(step.patches, at);
      if (at < 0) return -1;
    }
    return at;
  }

  /** Choose a value: by its place in the text, its path, or its number together with the version that number is from. */
  async select(target: { offset: number } | { path: PathSegment[] } | { node: number; start: number; version: number }, by: Origin): Promise<Detail | null> {
    const mine = ++this.choice;
    let question: { node?: number; offset?: number; path?: PathSegment[] };
    if ("node" in target) {
      if (target.version === this.state.version) question = { node: target.node };
      else {
        const offset = this.now(target.start, target.version);
        if (offset < 0) return null;
        question = { offset };
      }
    } else question = target;
    // A caret in the text is asked for all the time: it can wait for the reading that is on its way.
    if (this.state.reading) await this.settled();
    if (mine !== this.choice && by === "text") return null;
    const detail = await this.engine.ask("detail", question).catch(() => null);
    if (!detail || detail.version !== this.state.version) return null;
    this.at = "offset" in target && by === "text" ? target.offset : detail.from;
    const shown = by === "tree" ? null : await this.engine.ask("reveal", { node: detail.node }).catch(() => null);
    if (detail.version !== this.state.version) return null;
    this.choice = mine;
    const grown = shown !== null && shown.total !== this.state.rows;
    this.set({
      selection: shown ? { ...detail, row: shown.row } : detail,
      chosen: { by, count: this.state.chosen.count + 1 },
      ...(grown ? { rows: shown.total, folds: this.state.folds + 1 } : null),
    });
    return detail;
  }

  /** Open and close branches of the tree. */
  async fold(input: { node?: number; open?: boolean; all?: boolean; depth?: number }): Promise<void> {
    const { total, limited } = await this.engine.ask("fold", input);
    const { selection } = this.state;
    const again = selection ? await this.engine.ask("detail", { node: selection.node }) : null;
    this.set({ rows: total, folds: this.state.folds + 1, limited, ...(again && again.version === this.state.version && selection ? { selection: { ...selection, row: again.row } } : null) });
  }

  // ---- finding ----

  async find(typed: string, again = false): Promise<void> {
    const mine = ++this.search;
    if (typed.trim() === "") {
      if (this.state.finding) await this.engine.ask("find", { typed: "" }).catch(() => undefined);
      if (mine === this.search) this.set({ finding: null, folds: this.state.folds + 1 });
      return;
    }
    if (!again) this.set({ finding: { typed, result: this.state.finding?.result ?? null, at: -1 } });
    const result = await this.engine.ask("find", { typed });
    if (mine !== this.search) return;
    this.set({ finding: { typed, result, at: -1 }, folds: this.state.folds + 1 });
  }

  /** Go to the next or previous found value, from the selected one or from the start of the document. */
  async step(by: 1 | -1, fromStart = false): Promise<Detail | null> {
    const next = await this.engine.ask("step", { from: fromStart ? -1 : (this.state.selection?.node ?? 0), by });
    const { finding } = this.state;
    if (!next || !finding) return null;
    this.set({ finding: { ...finding, at: next.index } });
    return this.goTo(next.node, "find");
  }

  /** Choose a value by its number, which has to be from this version. */
  goTo(node: number, by: Origin): Promise<Detail | null> {
    return this.select({ node, start: 0, version: this.state.version }, by);
  }

  close() {
    if (this.timer) clearTimeout(this.timer);
    this.done();
    this.engine.close();
  }
}

/** What is shown when even reading failed, for instance for lack of memory. */
const failed = (version: number, length: number, said: Said): Summary => ({
  version,
  empty: false,
  size: length,
  bytes: 0,
  values: 0,
  depth: 0,
  objects: 0,
  arrays: 0,
  rows: 0,
  lines: false,
  faults: [{ said, message: inEnglish(said), offset: 0, line: 1, column: 1 }],
  faultCount: 1,
  read: 0,
  length,
  repeated: [],
  time: 0,
});

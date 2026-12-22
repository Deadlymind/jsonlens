import { Annotation, Compartment, EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { t } from "@/i18n";
import type { Change, JsonDocument } from "@/lib/document";
import { partAround, partBeside, type Part } from "@/lib/json/parts";
import type { Patch } from "@/lib/json/patches";
import { setMarks, type Marks } from "./marks";
import { baseFor, mannerOf, type Manner } from "./setup";

/** Up to this length the editor holds the whole text. Of longer ones it holds the part around the selected value. */
const WHOLE = 5_000_000;
const PART = 200_000;

/** Marks what the document told the editor, in contrast to what somebody typed. */
const told = Annotation.define<true>();

const labelOf = (transaction: Transaction): string =>
  transaction.isUserEvent("input.replace") ? t("Replace") : transaction.isUserEvent("input.paste") ? t("Paste") : transaction.isUserEvent("delete.cut") ? t("Cut") : transaction.isUserEvent("move") ? t("Move lines") : t("Typing");

/**
 * Keeps one editor and the document the same. The document owns the text and every step back;
 * the editor sends what was typed as patches, and gets the patches of everybody else.
 */
export class DocumentLink {
  readonly view: EditorView;
  private part: Part = { from: 0, to: 0, line: 1 };
  /** The editor holds the whole text and not just a part of it. */
  private full = true;
  private readonly manner = new Compartment();
  private readonly stop: (() => void)[];
  /** True while the document hears about something that the editor already shows. */
  private sending = false;
  private caretTimer = 0;
  private frame = 0;
  /** The last choice that was scrolled to, and whether the editor was out of sight at that time. */
  private seen = -1;
  private missed = false;
  private asked = 0;

  constructor(
    private readonly doc: JsonDocument,
    parent: HTMLElement,
    private look: Manner,
    private readonly onPart: (part: { first: number; last: number; before: boolean; after: boolean } | null) => void,
  ) {
    this.cut(doc.snapshot().selection?.from ?? 0);
    this.view = new EditorView({
      parent,
      state: this.fresh(),
      dispatchTransactions: (transactions, view) => {
        view.update(transactions);
        this.sent(transactions);
      },
    });
    this.stop = [doc.watch(this.changed), doc.subscribe(this.later)];
    this.later();
  }

  /** Take the part around a place, or everything. */
  private cut(place: number) {
    const { text } = this.doc;
    this.full = text.length <= WHOLE;
    this.part = this.full ? { from: 0, to: text.length, line: 1 } : partAround(text, place, PART);
  }

  /** Tell the page which lines are in the editor, once it is there. */
  private tellPart() {
    const { from, to, line } = this.part;
    this.onPart(this.full ? null : { first: line, last: line + this.view.state.doc.lines - 1, before: from > 0, after: to < this.doc.text.length });
  }

  private fresh(place?: number): EditorState {
    const { from, to } = this.part;
    const text = this.full ? this.doc.text : this.doc.text.slice(from, to);
    return EditorState.create({
      doc: text,
      selection: EditorSelection.cursor(Math.max(0, Math.min(text.length, (place ?? from) - from))),
      extensions: [
        this.manner.of(mannerOf(this.look)),
        baseFor(() => this.part.line),
        EditorView.domEventHandlers({
          // The undo of a phone's keyboard, or of the browser's own menu.
          beforeinput: (event) => {
            if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return false;
            event.preventDefault();
            if (event.inputType === "historyUndo") this.doc.undo();
            else this.doc.redo();
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.viewportChanged || (this.missed && update.geometryChanged)) this.later();
        }),
      ],
    });
  }

  // ---- from the editor to the document ----

  private sent(transactions: readonly Transaction[]) {
    const own = transactions.filter((transaction) => !transaction.annotation(told));
    if (!own.length) return;
    const head = () => this.part.from + this.view.state.selection.main.head;
    const changes = own.map((transaction) => transaction.changes).reduce((all, next) => all.compose(next));
    if (!changes.empty) {
      const patches: Patch[] = [];
      changes.iterChanges((from, to, _start, _end, inserted) => patches.push({ from: from + this.part.from, to: to + this.part.from, insert: inserted.toString() }));
      this.part = { ...this.part, to: this.part.to + changes.newLength - changes.length };
      const [first] = own;
      const typing = first.isUserEvent("input.type") || first.isUserEvent("delete.backward") || first.isUserEvent("delete.forward") || (first.isUserEvent("input") && !first.isUserEvent("input.paste") && !first.isUserEvent("input.replace"));
      this.sending = true;
      try {
        this.doc.apply(patches, { origin: "text", label: labelOf(first), key: typing ? "typing" : undefined, select: head() });
      } finally {
        this.sending = false;
      }
    } else if (own.some((transaction) => transaction.selection && transaction.isUserEvent("select"))) {
      // While somebody drags over the text only the place where they stop matters.
      window.clearTimeout(this.caretTimer);
      this.caretTimer = window.setTimeout(() => void this.doc.select({ offset: head() }, "text"), 30);
    }
  }

  // ---- from the document to the editor ----

  private changed = ({ patches }: Change) => {
    if (this.sending) return;
    window.clearTimeout(this.caretTimer);
    const [only] = patches;
    const all = patches.length === 1 && only.from === 0 && only.to >= this.view.state.doc.length;
    if (all || !this.full || this.doc.text.length > WHOLE) {
      this.cut(Math.min(this.doc.text.length, patches[0].from));
      this.view.setState(this.fresh(patches[0].from));
      this.tellPart();
      return;
    }
    this.part = { ...this.part, to: this.doc.text.length };
    this.view.dispatch({ changes: patches.map((patch) => ({ from: patch.from, to: patch.to, insert: patch.insert })), annotations: told.of(true) });
  };

  /** Many things may change at once: look at them together, right before the next picture. */
  private later = () => {
    if (!this.frame) this.frame = requestAnimationFrame(this.refresh);
  };

  private refresh = () => {
    this.frame = 0;
    const { selection, chosen, summary, reading, version, finding } = this.doc.snapshot();
    if (reading || !summary) return;
    if (this.seen < 0) this.tellPart();
    // A document that arrives broken opens at the place where it is broken.
    const fault = chosen.by === "load" && selection?.node === 0 ? summary.faults[0]?.offset : undefined;
    if (selection && (chosen.count !== this.seen ? chosen.by !== "text" : this.missed)) this.goTo(fault ?? selection.start, fault ?? selection.from);
    this.seen = chosen.count;
    const { from } = this.part;
    const next: Partial<Marks> = {};
    // The whole document is no choice: marking all of it would only be a tint.
    next.chosen = selection && selection.node > 0 ? { from: selection.from - from, to: selection.end - from } : null;
    next.faults = summary.faults.map(({ offset }) => offset - from);
    if (!finding?.result?.count) next.found = [];
    this.view.dispatch({ effects: setMarks.of(next), annotations: told.of(true) });
    if (finding?.result?.count) void this.markFound(version);
  };

  private async markFound(version: number) {
    const mine = ++this.asked;
    const { from, to } = this.view.viewport;
    const start = this.part.from;
    const spans = await this.doc.engine.ask("spans", { from: from + start, to: to + start }).catch(() => []);
    if (mine !== this.asked || version !== this.doc.snapshot().version) return;
    this.view.dispatch({ effects: setMarks.of({ found: spans.map(([a, b]) => [a - start, b - start] as const) }), annotations: told.of(true) });
  }

  /** Show a place without taking the keyboard away from wherever it is. */
  private goTo(place: number, entry = place) {
    if (place < this.part.from || place > this.part.to) {
      this.cut(place);
      this.view.setState(this.fresh(place));
      this.tellPart();
    }
    const { view } = this;
    const keep = (at: number) => Math.max(0, Math.min(view.state.doc.length, at - this.part.from));
    const { scrollTop, clientHeight } = view.scrollDOM;
    this.missed = clientHeight === 0;
    const { top, bottom } = view.lineBlockAt(keep(entry));
    // Whoever walks through the tree should not see the text jump at every step.
    const inSight = !this.missed && top > scrollTop + 24 && bottom < scrollTop + clientHeight - 24;
    view.dispatch({
      selection: EditorSelection.cursor(keep(place)),
      effects: inSight ? [] : EditorView.scrollIntoView(keep(entry), { y: "center" }),
      annotations: told.of(true),
    });
  }

  // ---- for the page ----

  /** Put the caret somewhere in the document and give the editor the keyboard. */
  focusAt(offset: number) {
    this.goTo(offset);
    this.view.focus();
  }

  showSearch() {
    openSearchPanel(this.view);
  }

  turnPage(way: -1 | 1) {
    const next = partBeside(this.doc.text, this.part, way, PART);
    const place = way > 0 ? next.from : next.to;
    this.part = next;
    this.view.setState(this.fresh(place));
    this.view.dispatch({ effects: EditorView.scrollIntoView(place - next.from, { y: way > 0 ? "start" : "end" }), annotations: told.of(true) });
    this.tellPart();
    this.later();
  }

  setManner(look: Manner) {
    this.look = look;
    this.view.dispatch({ effects: this.manner.reconfigure(mannerOf(look)), annotations: told.of(true) });
  }

  close() {
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.caretTimer);
    for (const stop of this.stop) stop();
    this.view.destroy();
  }
}

import { apart, type Part } from "./apart";
import { freeName, writeCsv, type CsvOptions } from "./csv";
import { compareDocuments, patchSteps, patchText, type Change, type DiffOptions, type DiffRow } from "./diff";
import { planEdit, type Edit, type Plan } from "./edit";
import { pictureOf, titleOf } from "./labels";
import { MendError, mend, mendLines, type Fix } from "./mend";
import { linesAround, type Around } from "./paint";
import { Notes, type Note } from "./notes";
import { applyPatches, type Patch } from "./patches";
import { toJsonPath, type PathSegment } from "./paths";
import { looksLikePath, query, QueryError } from "./query";
import { SaidError, inEnglish, type Said } from "./said";
import { suggestPaths, type Suggestion } from "./suggest";
import {
  ARRAY,
  FALSE,
  OBJECT,
  TEXT,
  TRUE,
  entryStart,
  isContainer,
  isInside,
  locate,
  nameEnd,
  nameOf,
  nodeAtOffset,
  nodeAtPath,
  pathOf,
  rawOf,
  readDocument,
  repeatedNames,
  scan,
  textOf,
  type DocIndex,
  type JsonError,
} from "./scan";
import { checkDocument, ruleNode, schemaText, type Checked, type Fault, type InferOptions } from "./schema";
import { nextFound, search } from "./search";
import { arrange, cellText, cellsOf, readTable, rowText, summarise, tablesIn, type Column, type Summary as ColumnSummary, type TableModel, type View } from "./table";
import { TreeRows, type Carry, type TreeRow } from "./tree-rows";
import { GROUP, blockOf, layoutMap, mixOf, spanOf, wholePlace, type MapLayout, type MapOptions, type Mix, type Place } from "./treemap";
import { toTypes } from "./types-write";
import { excerpt, excerptRun, format, preview, toLines, type Excerpt, type Indent } from "./write";
import { toYaml } from "./yaml-write";

export type Hint = "json" | "lines" | "auto";

export interface Summary {
  /** Counts the changes, so that a late answer about an older text can be told. */
  version: number;
  empty: boolean;
  /** UTF-8 bytes of the text as it is, and without any spacing. */
  size: number;
  bytes: number;
  values: number;
  depth: number;
  objects: number;
  arrays: number;
  rows: number;
  /** JSON Lines. */
  lines: boolean;
  faults: JsonError[];
  faultCount: number;
  /** Characters that could be read, of how many. */
  read: number;
  length: number;
  repeated: { path: PathSegment[]; offset: number; name: string }[];
  /** Milliseconds it took to read. */
  time: number;
}

export interface Crumb {
  node: number;
  kind: number;
  name: string | null;
  order: number;
  title: string | null;
}

/** Everything the interface shows about the selected value. */
export interface Detail {
  version: number;
  node: number;
  kind: number;
  name: string | null;
  order: number;
  siblings: number;
  /** Kind of the container around it, or -1 for the document itself. */
  inside: number;
  path: PathSegment[];
  trail: Crumb[];
  /** Where the entry, its name and its value lie in the text. */
  from: number;
  nameTo: number;
  start: number;
  end: number;
  line: number;
  column: number;
  count: number;
  values: number;
  bytes: number;
  share: number;
  /** A single value as written and in plain words; cut when it is very long. */
  raw: string | null;
  words: string | null;
  cut: boolean;
  row: number;
}

export interface FindResult {
  version: number;
  kind: "words" | "path";
  total: number;
  /** Values that can be stepped through. */
  count: number;
  truncated: boolean;
  computed: number[] | null;
  error: { said: Said; position: number } | null;
  time: number;
}

export interface FoundItem {
  node: number;
  path: PathSegment[];
  kind: number;
  preview: string;
}

export interface Peek extends Excerpt {
  node: number;
  /** A run of items, when `to` is not 0. */
  from: number;
  to: number;
  path: PathSegment[];
  kind: number;
  bytes: number;
  count: number;
  share: number;
  picture: string | null;
}

/** A branch that fills the map: the way to it, and a run of its items when not all of them are shown. */
export interface Zoom {
  path: PathSegment[];
  run: [number, number] | null;
}

export interface Chart extends MapLayout {
  version: number;
  /** What is really shown. Null is the whole document. */
  zoom: Zoom | null;
  trail: Crumb[];
  /** How many of the found or marked values are in each block. */
  hits: number[] | null;
  /** The block that holds the selected value, -1 when that is the whole map. */
  chosen: number;
  mix: Mix;
}

export interface TableInfo {
  version: number;
  source: number;
  path: PathSegment[];
  named: boolean;
  columns: Column[];
  cut: boolean;
  /** Rows after filtering, of how many. */
  rows: number;
  all: number;
}

export interface TableCell {
  node: number;
  kind: number;
  text: string;
}

export interface TableRow {
  node: number;
  label: string;
  cells: TableCell[];
}

export type ExportFormat = "json" | "min" | "lines" | "yaml" | "csv" | "types" | "schema";

export interface ExportOptions {
  indent: Indent;
  sort: boolean;
  delimiter: CsvOptions["delimiter"];
  header: boolean;
  nested: boolean;
  rootName: string;
}

export interface Exported {
  text: string;
  /** What could not be carried over exactly as it was. */
  notes: Note[];
  /** There are no rows to write. */
  empty?: boolean;
}

/** Two values that are compared, in full. */
export interface Whole {
  left: Excerpt | null;
  right: Excerpt | null;
  part: Part | null;
  /** Letters of the longest name with its value: when that does not fit into a row, the row alone is not enough. */
  longest: number;
}

export class NotPossible extends SaidError {}

const NO_SCHEMA: Said = { key: "A schema is an object, or just true or false." };
const BROKEN = "Fix the document first: it is not valid JSON.";
/** So many columns the usual spreadsheets have. */
const MOST_COLUMNS = 16_384;

const utf8Length = (text: string): number => {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 127) bytes += c < 2048 || (c >= 0xd800 && c <= 0xdfff) ? 1 : 2;
  }
  return bytes;
};

/**
 * One document with everything that is known about it: the index, the open branches, what was found, the table.
 * It has no idea where it runs. Small texts are handled right on the page, large ones in a worker.
 */
export class Session {
  private text = "";
  private doc: DocIndex = scan("null");
  private tree = new TreeRows(this.doc);
  private version = 0;
  private time = 0;
  private hint: Hint = "auto";
  private stale: Carry | null = null;
  private found: Int32Array = new Int32Array(0);
  private foundInOrder: Int32Array = new Int32Array(0);
  private table: { model: TableModel; order: Int32Array } | null = null;
  /** The table that was read last, to read it again after a change. */
  private asked: { path: PathSegment[]; view: View } | null = null;
  private plans = new Map<number, Plan & { how: Carry }>();
  private nextPlan = 1;
  private compared: { rows: DiffRow[]; lines: Int32Array; changes: Change[]; left: DocIndex; right: DocIndex; byPosition: boolean } | null = null;

  // ---- the text ----

  open({ text, hint = "auto", version }: { text: string; hint?: Hint; version: number }): Summary {
    this.text = text;
    this.hint = hint;
    this.version = version;
    this.stale = { by: "nothing" };
    this.asked = null;
    return this.summary();
  }

  /** Take over a change of the text. Reading it again waits until somebody asks, so that fast typing costs nothing. */
  change({ patches, plan, version }: { patches?: Patch[]; plan?: number; version: number }): void {
    const known = plan === undefined ? undefined : this.plans.get(plan);
    const list = patches ?? known?.patches ?? [];
    this.plans.clear();
    this.version = version;
    this.text = applyPatches(this.text, list);
    const how: Carry = known?.how ?? { by: "patches", rounds: [{ patches: list }] };
    // Several changes before anybody asked: follow the open branches through all of them.
    if (!this.stale) this.stale = how;
    else if (this.stale.by === "patches" && how.by === "patches") this.stale = { by: "patches", rounds: [...this.stale.rounds, ...how.rounds] };
    else if (this.stale.by !== "nothing") this.stale = { by: "path" };
  }

  private read(): DocIndex {
    if (!this.stale) return this.doc;
    const started = performance.now();
    const how = this.stale;
    this.stale = null;
    this.doc = this.text.trim() === "" ? scan("") : readDocument(this.text, this.hint);
    this.time = performance.now() - started;
    this.tree.carry(this.doc, how);
    this.found = this.foundInOrder = new Int32Array(0);
    this.table = null;
    this.plans.clear();
    return this.doc;
  }

  summary(): Summary {
    const doc = this.read();
    return {
      version: this.version,
      empty: this.text.trim() === "",
      size: utf8Length(this.text),
      bytes: doc.length ? doc.bytes[0] : 0,
      values: doc.length,
      depth: doc.depth,
      objects: doc.objects,
      arrays: doc.arrays,
      rows: this.tree.length,
      lines: doc.lines,
      faults: this.text.trim() === "" ? [] : doc.faults,
      faultCount: this.text.trim() === "" ? 0 : doc.faultCount,
      read: doc.read,
      length: this.text.length,
      repeated: repeatedNames(doc, 20).map(({ node, name }) => ({ path: pathOf(doc, node), offset: doc.name[node], name })),
      time: this.time,
    };
  }

  whole(): string {
    return this.text;
  }

  // ---- one value ----

  detail({ node, offset, path }: { node?: number; offset?: number; path?: PathSegment[] }): Detail | null {
    const doc = this.read();
    const at = node ?? (path ? nodeAtPath(doc, path) : nodeAtOffset(doc, offset ?? 0));
    if (at < 0 || at >= doc.length) return null;
    const up = doc.parent[at];
    const kind = doc.kind[at];
    const trail: Crumb[] = [];
    for (let step = at; step >= 0; step = doc.parent[step]) {
      const inList = doc.parent[step] >= 0 && doc.kind[doc.parent[step]] === ARRAY;
      trail.push({ node: step, kind: doc.kind[step], name: nameOf(doc, step), order: doc.order[step], title: inList ? titleOf(doc, step) : null });
    }
    const single = kind > ARRAY;
    const long = doc.end[at] - doc.start[at] > 20_000;
    return {
      version: this.version,
      node: at,
      kind,
      name: nameOf(doc, at),
      order: doc.order[at],
      siblings: up >= 0 ? doc.count[up] : 1,
      inside: up >= 0 ? doc.kind[up] : -1,
      path: pathOf(doc, at),
      trail: trail.reverse(),
      from: entryStart(doc, at),
      nameTo: doc.name[at] >= 0 ? nameEnd(doc, at) : -1,
      start: doc.start[at],
      end: doc.end[at],
      ...locate(doc.text, entryStart(doc, at)),
      count: doc.count[at],
      values: doc.size[at],
      bytes: doc.bytes[at],
      share: doc.bytes[at] / Math.max(1, doc.bytes[0]),
      raw: single ? doc.text.slice(doc.start[at], Math.min(doc.end[at], doc.start[at] + 20_000)) : null,
      words: kind === TEXT && !long ? textOf(doc, at) : null,
      cut: single && long,
      row: this.tree.rowOf(at),
    };
  }

  /** The value exactly as written. */
  raw({ node }: { node: number }): string {
    const doc = this.read();
    return doc.kind[node] === TEXT ? textOf(doc, node) : rawOf(doc, node);
  }

  /** What the lens shows: the beginning of a value, or of a run of items when `to` is given. */
  peek({ node, from = 0, to = 0, lines, width, clip }: { node: number; from?: number; to?: number; lines?: number; width?: number; clip?: number }): Peek {
    const doc = this.read();
    const shown = to ? excerptRun(doc, node, from, to, { lines, width, clip }) : excerpt(doc, node, { lines, width, clip });
    return { ...shown, node, from, to, path: pathOf(doc, node), kind: doc.kind[node], bytes: doc.bytes[node], count: doc.count[node], share: doc.bytes[node] / Math.max(1, doc.bytes[0]), picture: to ? null : pictureOf(doc, node) };
  }

  /** The lines around a place, also where the text is broken. */
  around({ offset, before, after, clip }: { offset: number; before?: number; after?: number; clip?: number }): Around {
    return linesAround(this.text, offset, before, after, clip);
  }

  // ---- the tree ----

  rows({ from, to }: { from: number; to: number }): { version: number; total: number; from: number; rows: TreeRow[] } {
    this.read();
    return { version: this.version, total: this.tree.length, from, rows: this.tree.slice(from, to, (node) => this.isFound(node)) };
  }

  fold({ node, open, all, depth }: { node?: number; open?: boolean; all?: boolean; depth?: number }): { total: number; limited: boolean } {
    this.read();
    if (depth !== undefined) this.tree.toDepth(depth);
    else if (node !== undefined && all && open !== undefined) this.tree.toggleAll(node, open);
    else if (node !== undefined) this.tree.toggle(node, open);
    return { total: this.tree.length, limited: this.tree.limited };
  }

  reveal({ node }: { node: number }): { total: number; row: number } {
    this.read();
    const row = this.tree.reveal(node);
    return { total: this.tree.length, row };
  }

  // ---- the map ----

  map({ place, width, height, options }: { place: Place | null; width: number; height: number; options?: MapOptions }): MapLayout & { version: number; hits: number[] | null; mix: Mix } {
    const doc = this.read();
    const wanted = place && place.node < doc.length && isContainer(doc, place.node) ? { ...place, to: Math.min(place.to, doc.count[place.node]) } : wholePlace(doc);
    const layout = layoutMap(doc, wanted, width, height, options);
    return { ...layout, version: this.version, hits: this.hitsIn(layout, this.found), mix: mixOf(doc, ...spanOf(doc, wanted)) };
  }

  /**
   * The map of the workspace. It stays zoomed to a branch for as long as that holds the selected value,
   * and zooms out just far enough when it does not. `marks` are values to point out instead of the found ones.
   */
  chart({ zoom, node, marks, width, height, options }: { zoom: Zoom | null; node: number; marks?: number[]; width: number; height: number; options?: MapOptions }): Chart {
    const doc = this.read();
    const place = this.zoomed(zoom, node);
    const layout = layoutMap(doc, place, width, height, options);
    const all = !doc.length || (place.from === 0 && place.to === doc.count[place.node]);
    const inside = doc.length > 0 && node > place.node && node < place.node + doc.size[place.node];
    return {
      ...layout,
      version: this.version,
      zoom: place.node === 0 && all ? null : { path: pathOf(doc, place.node), run: all ? null : [place.from, place.to] },
      trail: this.detail({ node: place.node })?.trail ?? [],
      hits: this.hitsIn(layout, marks ? Int32Array.from(marks).sort() : this.found),
      chosen: inside ? blockOf(doc, layout.blocks, node) : -1,
      mix: mixOf(doc, ...spanOf(doc, place)),
    };
  }

  private zoomed(zoom: Zoom | null, node: number): Place {
    const doc = this.doc;
    if (!zoom || !doc.length) return wholePlace(doc);
    let at = nodeAtPath(doc, zoom.path);
    if (at < 0 || !isContainer(doc, at) || !doc.count[at]) return wholePlace(doc);
    if (zoom.run && isInside(doc, node, at)) {
      const from = Math.min(zoom.run[0], doc.count[at] - 1);
      const to = Math.min(zoom.run[1], doc.count[at]);
      let child = node;
      while (child !== at && doc.parent[child] !== at) child = doc.parent[child];
      if (child === at || (doc.order[child] >= from && doc.order[child] < to)) return { node: at, from, to };
    }
    if (node === at) return wholePlace(doc, at);
    while (at > 0 && !(node > at && isInside(doc, node, at))) at = doc.parent[at];
    return wholePlace(doc, Math.max(0, at));
  }

  /**
   * How many of these values lie in each block. Null when there are none at all. A found object or list lights
   * everything in it, unless something inside of it was found as well: then that says more.
   */
  private hitsIn(layout: MapLayout, list: Int32Array): number[] | null {
    if (!list.length || !this.doc.length) return null;
    const { doc } = this;
    const { place, blocks } = layout;
    const alone = (node: number) => between(list, node, node + 1) > 0 && between(list, node + 1, node + doc.size[node]) === 0;
    let whole = false;
    for (let at = place.node; at >= 0 && !whole; at = doc.parent[at]) whole = alone(at);
    const lit: boolean[] = [];
    return blocks.map((block, k) => {
      const { up } = block;
      lit[k] = up < 0 ? whole : lit[up] || (blocks[up].kind !== GROUP && alone(blocks[up].node));
      return between(list, ...spanOf(doc, block.kind === GROUP ? block : wholePlace(doc, block.node))) || Number(lit[k]);
    });
  }

  // ---- finding ----

  find({ typed }: { typed: string }): FindResult {
    const doc = this.read();
    const started = performance.now();
    const kind = looksLikePath(typed) ? "path" : "words";
    const result: FindResult = { version: this.version, kind, total: 0, count: 0, truncated: false, computed: null, error: null, time: 0 };
    this.found = this.foundInOrder = new Int32Array(0);
    if (kind === "path") {
      try {
        const matches = query(doc, typed.trim());
        this.foundInOrder = matches.nodes;
        this.found = matches.nodes.slice().sort();
        result.total = matches.nodes.length;
        result.truncated = matches.truncated;
        result.computed = matches.computed;
      } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        result.error = { said: error.said, position: error.position + (typed.length - typed.trimStart().length) };
      }
    } else if (typed.trim()) {
      const hits = search(doc, typed);
      this.found = this.foundInOrder = hits.nodes;
      result.total = hits.total;
      result.truncated = hits.total > hits.nodes.length;
    }
    result.count = this.found.length;
    result.time = performance.now() - started;
    return result;
  }

  private isFound(node: number): boolean {
    return between(this.found, node, node + 1) > 0;
  }

  foundItems({ from, to }: { from: number; to: number }): FoundItem[] {
    const doc = this.read();
    return Array.from(this.foundInOrder.slice(from, to), (node) => ({ node, path: pathOf(doc, node), kind: doc.kind[node], preview: preview(doc, node, 200) }));
  }

  /** The found value to go to next from where the reader is, as its place in the list. */
  step({ from, by }: { from: number; by: 1 | -1 }): { index: number; node: number } | null {
    this.read();
    if (!this.found.length) return null;
    const at = nextFound(this.found, by === 1 ? from + 1 : from);
    const index = by === 1 ? at : (at - 1 + this.found.length) % this.found.length;
    return { index, node: this.found[index] };
  }

  /** What was found inside a stretch of the text, for marking it there. */
  spans({ from, to }: { from: number; to: number }): [number, number][] {
    const doc = this.read();
    const out: [number, number][] = [];
    if (!this.found.length || !doc.length) return out;
    let k = nextFound(this.found, Math.max(0, nodeAtOffset(doc, from)));
    if (k < 0 || this.found[k] < nodeAtOffset(doc, from)) k = 0;
    for (; k < this.found.length && out.length < 400; k++) {
      const node = this.found[k];
      const start = entryStart(doc, node);
      if (start > to) break;
      if (doc.end[node] > from) out.push([start, doc.end[node]]);
    }
    return out;
  }

  /** Questions this document has an answer to, for people who do not know JSONPath by heart. */
  suggest(): Suggestion[] {
    return suggestPaths(this.read());
  }

  /** All results as text: the values as a JSON list, or their paths. */
  foundText({ as }: { as: "values" | "paths" }): string {
    const doc = this.read();
    if (as === "paths") return Array.from(this.foundInOrder, (node) => toJsonPath(pathOf(doc, node))).join("\n");
    return `[\n${Array.from(this.foundInOrder, (node) => `  ${format(doc, "2", { node, list: true }).replaceAll("\n", "\n  ")}`).join(",\n")}\n]`;
  }

  // ---- changing ----

  private keep(plan: Plan, how: Carry): { plan: number; patches: Patch[]; select: number } {
    const id = this.nextPlan++;
    this.plans.set(id, { ...plan, how });
    return { plan: id, patches: plan.patches, select: plan.select };
  }

  edit(edit: Edit): { plan: number; patches: Patch[]; select: number } {
    const plan = planEdit(this.read(), edit);
    return this.keep(plan, { by: "patches", rounds: [{ patches: plan.patches, carried: plan.carried }] });
  }

  /** The whole text with other spacing, or with sorted names. */
  reformat({ indent, sort }: { indent: Indent; sort?: boolean }): { plan: number; patches: Patch[]; select: number } {
    const doc = this.read();
    if (doc.faultCount) throw new NotPossible(BROKEN);
    const insert = format(doc, indent, { sort });
    const same = insert === this.text;
    return this.keep({ patches: same ? [] : [{ from: 0, to: this.text.length, insert }], select: 0 }, { by: sort ? "path" : "order" });
  }

  /** JSON Lines to a list, or a list to JSON Lines. */
  relist({ to }: { to: "lines" | "list" }): { plan: number; patches: Patch[]; select: number } {
    const doc = this.read();
    if (doc.faultCount) throw new NotPossible(BROKEN);
    if (to === "lines" && doc.kind[0] !== ARRAY) throw new NotPossible("Only a list can become JSON Lines: one line for each item.");
    this.hint = to === "lines" ? "lines" : "auto";
    return this.keep({ patches: [{ from: 0, to: this.text.length, insert: to === "lines" ? toLines(doc) : format(doc, "2", { list: true }) }], select: 0 }, { by: "path" });
  }

  mend(): { plan: number; patches: Patch[]; select: number; fixes: Fix[]; lines: boolean } {
    let lines = this.read().lines;
    let mended: ReturnType<typeof mend>;
    try {
      mended = lines ? mendLines(this.text) : mend(this.text);
    } catch (error) {
      // A value that goes over several lines makes sense only together with the lines around it.
      if (!lines || !(error instanceof MendError)) throw error;
      lines = false;
      mended = mend(this.text);
    }
    const { patches, fixes } = mended;
    this.hint = lines ? "lines" : "json";
    return { ...this.keep({ patches, select: fixes[0]?.places[0]?.from ?? 0 }, { by: "patches", rounds: [{ patches }] }), fixes, lines };
  }

  // ---- tables ----

  tables(): { node: number; path: PathSegment[]; count: number; objects: boolean }[] {
    const doc = this.read();
    return tablesIn(doc).map((node) => ({ node, path: pathOf(doc, node), count: doc.count[node], objects: doc.kind[node + 1] === OBJECT }));
  }

  openTable({ source, view }: { source: number; view: View }): TableInfo {
    const doc = this.read();
    if (this.table?.model.source !== source) this.table = null;
    const model = this.table?.model ?? readTable(doc, source);
    const order = arrange(doc, model, view);
    this.table = { model, order };
    this.asked = { path: pathOf(doc, source), view };
    return { version: this.version, source, path: pathOf(doc, source), named: model.named, columns: model.columns, cut: model.cut, rows: order.length, all: model.rows.length };
  }

  tableRows({ from, to, columns }: { from: number; to: number; columns: number[] }): TableRow[] {
    const doc = this.read();
    if (!this.table) return [];
    const { model, order } = this.table;
    const cells = new Int32Array(model.columns.length);
    const out: TableRow[] = [];
    for (let k = Math.max(0, from); k < Math.min(to, order.length); k++) {
      const node = model.rows[order[k]];
      cellsOf(doc, model, node, cells);
      out.push({
        node,
        label: model.named ? (nameOf(doc, node) as string) : String(doc.order[node]),
        cells: columns.map((column) => ({ node: cells[column], kind: cells[column] < 0 ? -1 : doc.kind[cells[column]], text: cellText(doc, cells[column], 160) })),
      });
    }
    return out;
  }

  /** Where in the shown rows a value is, for following the selection. -1 when it is not in the table. */
  tableRowOf({ node }: { node: number }): { row: number; column: number } {
    const doc = this.read();
    if (!this.table) return { row: -1, column: -1 };
    const { model, order } = this.table;
    let row = node;
    while (row >= 0 && doc.parent[row] !== model.source) row = doc.parent[row];
    if (row < 0) return { row: -1, column: -1 };
    const cells = cellsOf(doc, model, row);
    let column = -1;
    for (let at = node; at !== row && at >= 0 && column < 0; at = doc.parent[at]) column = cells.indexOf(at);
    return { row: order.indexOf(doc.order[row]), column };
  }

  columnSummary({ column }: { column: number }): ColumnSummary | null {
    const doc = this.read();
    return this.table ? summarise(doc, this.table.model, this.table.order, column) : null;
  }

  /** The table as it is shown: only its rows, in this order, and only the columns that are not hidden. */
  tableText({ as, hidden, delimiter }: { as: "csv" | "json" | "lines"; hidden: readonly string[]; delimiter: CsvOptions["delimiter"] }): Exported {
    const doc = this.read();
    // The document was changed a moment ago, and nobody has looked at the table since.
    if (!this.table && this.asked) this.openTable({ source: Math.max(0, nodeAtPath(doc, this.asked.path)), view: this.asked.view });
    if (!this.table) return { text: "", notes: [], empty: true };
    const { model, order } = this.table;
    const notes = new Notes();
    if (as === "csv") {
      // The screen stops at some hundred columns, a file does not.
      const whole = model.cut ? readTable(doc, model.source, { ...model.options, limit: MOST_COLUMNS }) : model;
      if (whole.cut) throw tooWide();
      const columns = whole.columns.flatMap(({ key }, k) => (hidden.includes(key) ? [] : [k]));
      return { text: writeCsv(doc, whole, { delimiter, header: true }, order, columns, notes), notes: notes.list };
    }
    const without = new Set(model.columns.flatMap(({ key }, k) => (hidden.includes(key) ? [k] : [])));
    const { named, rows } = model;
    const nameOfRow = (row: number) => doc.text.slice(doc.name[row], nameEnd(doc, row));
    if (as === "json") {
      const written = Array.from(order, (k) => `${named ? `${nameOfRow(rows[k])}:` : ""}${rowText(doc, model, rows[k], without) ?? (doc.kind[rows[k]] === ARRAY ? "[]" : "{}")}`);
      return { text: format(scan(named ? `{${written.join(",")}}` : `[${written.join(",")}]`), "2"), notes: [] };
    }
    // A line has no name of its own, so the name of the row goes into it.
    const taken = (name: string) => model.columns.some(({ path }) => path[0] === name);
    const label = JSON.stringify(freeName("name", taken));
    const lines = Array.from(order, (k) => {
      const row = rows[k];
      const text = rowText(doc, model, row, without) ?? (doc.kind[row] === ARRAY ? "[]" : "{}");
      if (!named) return `${text}\n`;
      const rest = doc.kind[row] === OBJECT ? text.slice(1, -1) : `"value":${text}`;
      return `{${label}:${nameOfRow(row)}${rest ? `,${rest}` : ""}}\n`;
    });
    return { text: lines.join(""), notes: [] };
  }

  // ---- other notations ----

  export({ format: wanted, options, node = 0 }: { format: ExportFormat; options: ExportOptions; node?: number }): Exported {
    const doc = this.read();
    if (doc.faultCount) throw new NotPossible(BROKEN);
    if (!doc.length) throw new NotPossible("Paste or open a document first.");
    const branch = node === 0 ? doc : scan(rawOf(doc, node));
    const notes = new Notes();
    const written = (text: string): Exported => ({ text, notes: notes.list });
    switch (wanted) {
      case "json":
        return written(format(branch, options.indent, { sort: options.sort }));
      case "min":
        return written(format(branch, "min", { sort: options.sort }));
      case "lines": {
        const list = listIn(branch, notes);
        if (!list && branch.kind[0] !== ARRAY) notes.add("oneRow");
        const lines = toLines(branch, list);
        return lines ? written(lines) : { text: "", notes: [], empty: true };
      }
      case "yaml":
        return written(toYaml(branch, options.indent === "4" ? 4 : 2, notes));
      case "types":
        return written(toTypes(branch, options.rootName));
      case "schema":
        return written(`${schemaText(branch, 0)}\n`);
      case "csv": {
        if (branch.kind[0] > ARRAY) throw new NotPossible("CSV needs an array of objects (or a single object). This document is a single value.");
        const list = listIn(branch, notes);
        const single = !list && branch.kind[0] === OBJECT;
        if (single) notes.add("oneRow");
        const used = single ? scan(`[${rawOf(branch, 0)}]`) : branch;
        let table = readTable(used, list, { nested: options.nested, lists: options.nested, limit: MOST_COLUMNS });
        if (table.cut && options.nested) {
          notes.add("together", String(MOST_COLUMNS));
          table = readTable(used, list, { nested: false, lists: false, limit: MOST_COLUMNS });
        }
        if (table.cut) throw tooWide();
        if (!table.rows.length) return { text: "", notes: [], empty: true };
        // Rows that are lists have places and no names. Their file starts with the first row.
        const plain = options.header && table.columns.length > 0 && table.columns.every(({ path }) => typeof path[0] === "number");
        if (plain) notes.add("noNames");
        return written(writeCsv(used, table, { delimiter: options.delimiter, header: options.header && !plain }, undefined, undefined, notes));
      }
    }
  }

  // ---- schemas ----

  infer({ node = 0, options }: { node?: number; options: InferOptions }): string {
    const doc = this.read();
    if (doc.faultCount) throw new NotPossible(BROKEN);
    return schemaText(doc, node, options);
  }

  check({ schema }: { schema: string }): (Omit<Checked, "faults"> & { faults: (Fault & { path: PathSegment[]; line: number; rule: string; ruleOffset: number })[]; error: null }) | { error: JsonError } {
    const doc = this.read();
    if (doc.faultCount) throw new NotPossible(BROKEN);
    const rules = scan(schema);
    if (rules.faults.length) return { error: rules.faults[0] };
    if (rules.kind[0] !== OBJECT && rules.kind[0] !== TRUE && rules.kind[0] !== FALSE) return { error: { said: NO_SCHEMA, message: inEnglish(NO_SCHEMA), offset: 0, line: 1, column: 1 } };
    const checked = checkDocument(doc, rules);
    return {
      ...checked,
      error: null,
      faults: checked.faults.map((fault) => ({ ...fault, path: pathOf(doc, fault.node), line: locate(doc.text, doc.start[fault.node]).line, ruleOffset: entryStart(rules, ruleNode(rules, fault.at)) })),
    };
  }

  // ---- comparing ----

  compare({ left, right, options }: { left: string; right: string; options: DiffOptions }): {
    errors: [JsonError | null, JsonError | null];
    total: number;
    /** Lines when old and new stand below each other. */
    lines: number;
    added: number;
    removed: number;
    changed: number;
    truncated: boolean;
    changes: (Change & { line: number })[];
    /** The same text, letter by letter. */
    exact: boolean;
    /** A name that an object has more than once. Only its last value was compared. */
    doubled: string | null;
  } {
    const a = readDocument(left);
    const b = readDocument(right);
    const errors: [JsonError | null, JsonError | null] = [a.faults[0] ?? null, b.faults[0] ?? null];
    if (errors[0] || errors[1]) {
      this.compared = null;
      return { errors, total: 0, lines: 0, added: 0, removed: 0, changed: 0, truncated: false, changes: [], exact: false, doubled: null };
    }
    const { rows, changes, ...rest } = compareDocuments(a, b, options);
    const { lines, first } = belowEachOther(rows);
    this.compared = { rows, lines, changes, left: a, right: b, byPosition: options.byPosition };
    const doubled = [a, b].flatMap((doc) => repeatedNames(doc, 1))[0]?.name ?? null;
    return { errors, total: rows.length, lines: lines.length, ...rest, changes: changes.map((change) => ({ ...change, line: first[change.row] ?? 0 })), exact: left === right, doubled };
  }

  compareRows({ from, to }: { from: number; to: number }): DiffRow[] {
    return this.compared?.rows.slice(from, to) ?? [];
  }

  /** The same with old and new below each other, for narrow screens. */
  compareLines({ from, to }: { from: number; to: number }): DiffRow[] {
    if (!this.compared) return [];
    const { rows, lines } = this.compared;
    return Array.from(lines.slice(from, to), (line) => {
      const row = rows[line >> 1];
      if (row.left === null || row.right === null || row.kind === "same") return row;
      return line & 1 ? { ...row, kind: "added", left: null } : { ...row, kind: "removed", right: null };
    });
  }

  /** Both sides of a row from the first to the last letter, for what is too long for a line or folded away. */
  compareWhole({ left, right }: { left: number; right: number }): Whole {
    const side = (doc: DocIndex | undefined, node: number) => (doc && node >= 0 && node < doc.length ? excerpt(doc, node, { lines: 300, width: 64, clip: 20_000, name: true }) : null);
    const one = side(this.compared?.left, left);
    const two = side(this.compared?.right, right);
    const texts = this.compared !== null && left >= 0 && right >= 0 && this.compared.left.kind[left] === TEXT && this.compared.right.kind[right] === TEXT;
    const lineOf = (shown: Excerpt | null) => shown?.lines[0].tokens.map(({ text }) => text).join("") ?? "";
    const { tokens } = one?.lines[0] ?? { tokens: [] };
    const start = tokens.slice(0, -1).reduce((sum, { text }) => sum + text.length, 1);
    let longest = 0;
    // The space behind the colon counts as well, the text may have been written without it.
    const measure = (doc: DocIndex, node: number) => {
      for (let at = node; at < node + doc.size[node]; at++) if (doc.kind[at] > ARRAY) longest = Math.max(longest, doc.end[at] - entryStart(doc, at) + 1);
    };
    if (this.compared && one) measure(this.compared.left, left);
    if (this.compared && two) measure(this.compared.right, right);
    return { left: one, right: two, part: texts ? apart(lineOf(one), lineOf(two), start) : null, longest };
  }

  patch(): string {
    if (!this.compared) return "[]";
    const { left, right, byPosition } = this.compared;
    return `${patchText(patchSteps(left, right, { byPosition }))}\n`;
  }

  // ---- texts inside texts ----

  /** The document as one JSON string, or the JSON that is inside such a string. */
  wrap({ how }: { how: "escape" | "unescape" }): string {
    if (how === "escape") return JSON.stringify(this.text);
    const typed = this.text.trim();
    const candidates = [typed, `"${typed}"`, `"${typed.replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/(^|[^\\])((?:\\\\)*)(?=")/g, "$1$2\\")}"`];
    for (const candidate of candidates) {
      const doc = scan(candidate);
      if (doc.length === 1 && !doc.faults.length && doc.kind[0] === TEXT) {
        const inner = textOf(doc, 0);
        if (inner !== typed) return inner;
      }
    }
    throw new NotPossible('This is not an escaped JSON string. Unescape expects text such as "{\\"a\\":1}".');
  }
}

/** One line for every row, two where a value changed: twice the number of the row, plus one for the new side. */
function belowEachOther(rows: readonly DiffRow[]): { lines: Int32Array; first: Int32Array } {
  const lines = new Int32Array(rows.length * 2);
  const first = new Int32Array(rows.length);
  let count = 0;
  rows.forEach((row, k) => {
    first[k] = count;
    lines[count++] = k * 2;
    if (row.kind === "changed" && row.left !== null && row.right !== null) lines[count++] = k * 2 + 1;
  });
  return { lines: lines.slice(0, count), first };
}

/** How many of these numbers, which are in order, are at least `from` and below `to`. */
function between(list: Int32Array, from: number, to: number): number {
  const lower = (value: number) => {
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle] < value) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return lower(to) - lower(from);
}

/**
 * The list that stands for the whole document: itself, or the only list of objects inside a wrapper. What stands
 * beside such a list is not written, so that is noted.
 */
function listIn(doc: DocIndex, notes: Notes): number {
  if (doc.kind[0] !== OBJECT) return 0;
  const stop = doc.size[0];
  let list = 0;
  let others = 0;
  let first = "";
  for (let child = 1; child < stop; child += doc.size[child]) {
    if (doc.kind[child] === ARRAY && doc.count[child] > 0 && doc.kind[child + 1] === OBJECT) {
      if (list) return 0;
      list = child;
    } else if (++others === 1) first = nameOf(doc, child) as string;
  }
  if (!list) return 0;
  const name = nameOf(doc, list) as string;
  if (others) notes.add("beside", name, first, others);
  else notes.add("rows", name);
  return list;
}

const tooWide = () => new NotPossible("This table has more than {token} columns. That is more than a spreadsheet can hold.", { token: String(MOST_COLUMNS) });


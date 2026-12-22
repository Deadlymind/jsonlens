import { compareNumbers } from "./query";
import { ARRAY, FALSE, NULL, NUMBER, OBJECT, TEXT, TRUE, nameOf, textOf, type DocIndex } from "./scan";
import { format, preview } from "./write";

export interface Column {
  /** The names that lead to the cell from the row, joined with dots. "" is the row itself. */
  key: string;
  path: string[];
  /** Rows that have this value. */
  filled: number;
  /** How many of them are of each kind, in the order of the kinds in scan.ts. */
  kinds: number[];
}

export interface Table {
  /** The list or object whose children are the rows. */
  source: number;
  rows: Int32Array;
  /** Rows of an object have names instead of positions. */
  named: boolean;
  columns: Column[];
  /** More columns than can be shown: the rest is left out. */
  cut: boolean;
}

export interface TableOptions {
  /** Take objects apart into dotted columns such as harbour.lat. */
  nested: boolean;
  /** Take lists apart as well (tags.0, tags.1). Otherwise a list is one cell. */
  lists: boolean;
  /** Most columns to make. */
  limit?: number;
}

interface Branch {
  column: number;
  inner: Map<string, Branch>;
}

const newBranch = (): Branch => ({ column: -1, inner: new Map() });

/** Calls `touch` for every cell of a row, with the branch of the column it belongs to. */
function walkRow(doc: DocIndex, row: number, root: Branch, options: TableOptions, touch: (branch: Branch, node: number, path: string[]) => void, make: boolean) {
  const path: string[] = [];
  const visit = (node: number, branch: Branch) => {
    const kind = doc.kind[node];
    const open = doc.count[node] > 0 && ((kind === OBJECT && (options.nested || path.length === 0)) || (kind === ARRAY && (options.lists || (path.length === 0 && options.nested))));
    if (!open || path.length > 12) {
      touch(branch, node, path);
      return;
    }
    const stop = node + doc.size[node];
    for (let child = node + 1; child < stop; child += doc.size[child]) {
      const name = nameOf(doc, child) ?? String(doc.order[child]);
      let next = branch.inner.get(name);
      if (!next) {
        if (!make) continue;
        next = newBranch();
        branch.inner.set(name, next);
      }
      path.push(name);
      visit(child, next);
      path.pop();
    }
  };
  visit(row, root);
}

export interface TableModel extends Table {
  root: Branch;
  options: TableOptions;
}

/** Read a list (or an object of similar objects) as rows and columns. */
export function readTable(doc: DocIndex, source: number, options: TableOptions = { nested: true, lists: false }): TableModel {
  const rows: number[] = [];
  const stop = source + doc.size[source];
  for (let child = source + 1; child < stop; child += doc.size[child]) rows.push(child);
  const root = newBranch();
  const columns: Column[] = [];
  const limit = options.limit ?? 500;
  let cut = false;
  for (const row of rows) {
    walkRow(
      doc,
      row,
      root,
      options,
      (branch, node, path) => {
        if (branch.column < 0) {
          if (columns.length >= limit) {
            cut = true;
            return;
          }
          branch.column = columns.length;
          columns.push({ key: path.join("."), path: [...path], filled: 0, kinds: [0, 0, 0, 0, 0, 0, 0] });
        }
        const column = columns[branch.column];
        column.filled++;
        column.kinds[doc.kind[node]]++;
      },
      true,
    );
  }
  return { source, rows: Int32Array.from(rows), named: doc.kind[source] === OBJECT, columns, cut, root, options };
}

/** The value of every column in one row, -1 where the row has none. */
export function cellsOf(doc: DocIndex, table: TableModel, row: number, into = new Int32Array(table.columns.length)): Int32Array {
  into.fill(-1);
  walkRow(doc, row, table.root, table.options, (branch, node) => {
    if (branch.column >= 0) into[branch.column] = node;
  }, false);
  return into;
}

/** What a cell says, without quotes. */
export function cellText(doc: DocIndex, node: number, room = 200): string {
  if (node < 0) return "";
  const kind = doc.kind[node];
  if (kind === TEXT) {
    const text = textOf(doc, node);
    return text.length > room ? `${text.slice(0, room)}…` : text;
  }
  return kind > ARRAY ? doc.text.slice(doc.start[node], doc.end[node]) : preview(doc, node, room);
}

export interface View {
  /** By which column, named by its key: columns move when the document changes. */
  sort: { key: string; down: boolean } | null;
  /** What was typed under each column, by column key. */
  filters: Record<string, string>;
}

type Test = (node: number) => boolean;

/**
 * Turn what was typed under a column into a test: words are searched for, `=` wants exactly this,
 * `!` excludes, `>` `>=` `<` `<=` compare. `=` alone finds empty cells, `!` alone filled ones.
 */
export function readFilter(doc: DocIndex, typed: string): Test | null {
  const wanted = typed.trim();
  if (!wanted) return null;
  const isEmpty = (node: number) => node < 0 || doc.kind[node] === NULL || (doc.kind[node] === TEXT && doc.end[node] - doc.start[node] === 2);
  if (wanted === "=") return isEmpty;
  if (wanted === "!") return (node) => !isEmpty(node);
  const compare = /^(>=|<=|>|<)\s*(.+)$/.exec(wanted);
  if (compare) {
    const [, sign, text] = compare;
    const number = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(text) ? text : null;
    const holds = (order: number) => (sign === ">" ? order > 0 : sign === ">=" ? order >= 0 : sign === "<" ? order < 0 : order <= 0);
    return (node) => {
      if (node < 0) return false;
      if (doc.kind[node] === NUMBER) return number !== null && holds(compareNumbers(doc.text.slice(doc.start[node], doc.end[node]), number));
      // Dates and other texts in the order of the alphabet.
      return doc.kind[node] === TEXT && number === null && holds(textOf(doc, node) < text ? -1 : textOf(doc, node) === text ? 0 : 1);
    };
  }
  if (wanted[0] === "=") {
    const exact = wanted.slice(1).trim().toLowerCase();
    return (node) => node >= 0 && cellText(doc, node, Infinity).toLowerCase() === exact;
  }
  if (wanted[0] === "!") {
    const without = wanted.slice(1).trim().toLowerCase();
    return (node) => node < 0 || !cellText(doc, node, Infinity).toLowerCase().includes(without);
  }
  const part = wanted.toLowerCase();
  return (node) => node >= 0 && cellText(doc, node, Infinity).toLowerCase().includes(part);
}

const RANK: Record<number, number> = { [NUMBER]: 0, [TEXT]: 1, [FALSE]: 2, [TRUE]: 3, [NULL]: 5 };

/** The rows to show, in order: positions in `table.rows`. */
export function arrange(doc: DocIndex, table: TableModel, view: View): Int32Array {
  const tests: [number, Test][] = [];
  table.columns.forEach((column, k) => {
    const test = readFilter(doc, view.filters[column.key] ?? "");
    if (test) tests.push([k, test]);
  });
  const by = view.sort ? table.columns.findIndex(({ key }) => key === view.sort?.key) : -1;
  const sort = by < 0 ? null : view.sort;
  const kept: number[] = [];
  const keys: { rank: number; number: number; raw: string }[] = [];
  const cells = new Int32Array(table.columns.length);
  for (let row = 0; row < table.rows.length; row++) {
    if (tests.length || sort) cellsOf(doc, table, table.rows[row], cells);
    if (!tests.every(([column, test]) => test(cells[column]))) continue;
    kept.push(row);
    if (!sort) continue;
    const node = cells[by];
    const kind = node < 0 ? -1 : doc.kind[node];
    const raw = kind === TEXT ? textOf(doc, node) : kind === NUMBER ? doc.text.slice(doc.start[node], doc.end[node]) : "";
    keys[row] = { rank: node < 0 ? 6 : (RANK[kind] ?? 4), number: kind === NUMBER ? Number(raw) : kind >= 0 && kind <= ARRAY ? doc.count[node] : 0, raw };
  }
  if (sort) {
    const words = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const way = sort.down ? -1 : 1;
    kept.sort((a, b) => {
      const x = keys[a];
      const y = keys[b];
      // Empty cells stay at the end, whichever way the column is sorted.
      if (x.rank !== y.rank) return x.rank >= 5 || y.rank >= 5 ? x.rank - y.rank : (x.rank - y.rank) * way;
      const order = x.rank === 0 ? (x.number === y.number ? compareNumbers(x.raw, y.raw) : x.number - y.number) : x.rank === 1 ? words.compare(x.raw, y.raw) || (x.raw < y.raw ? -1 : x.raw > y.raw ? 1 : 0) : x.number - y.number;
      return order * way || a - b;
    });
  }
  return Int32Array.from(kept);
}

export interface Summary {
  filled: number;
  empty: number;
  numbers: number;
  least: number;
  most: number;
  sum: number;
}

/** Totals of one column over the rows that are shown. */
export function summarise(doc: DocIndex, table: TableModel, order: ArrayLike<number>, column: number): Summary {
  const cells = new Int32Array(table.columns.length);
  const out: Summary = { filled: 0, empty: 0, numbers: 0, least: Infinity, most: -Infinity, sum: 0 };
  for (let k = 0; k < order.length; k++) {
    const node = cellsOf(doc, table, table.rows[order[k]], cells)[column];
    if (node < 0 || doc.kind[node] === NULL) {
      out.empty++;
      continue;
    }
    out.filled++;
    if (doc.kind[node] !== NUMBER) continue;
    const value = Number(doc.text.slice(doc.start[node], doc.end[node]));
    out.numbers++;
    out.sum += value;
    if (value < out.least) out.least = value;
    if (value > out.most) out.most = value;
  }
  return out;
}

/** Lists in a document that make sense as a table, the largest first. */
export function tablesIn(doc: DocIndex, limit = 40): number[] {
  const found: number[] = [];
  for (let node = 0; node < doc.length; node++) {
    if (doc.kind[node] > ARRAY || doc.count[node] === 0) continue;
    const first = doc.kind[node + 1];
    if (doc.kind[node] === ARRAY ? first !== ARRAY || doc.count[node + 1] > 0 : first === OBJECT && doc.count[node] > 1 && isAlike(doc, node)) found.push(node);
  }
  const holdsObjects = (node: number) => (doc.kind[node + 1] === OBJECT ? 1 : 0);
  return found.sort((a, b) => holdsObjects(b) - holdsObjects(a) || doc.count[b] - doc.count[a] || a - b).slice(0, limit);
}

/** An object used as a list: every value is an object, and the first two share a name. */
function isAlike(doc: DocIndex, node: number): boolean {
  const stop = node + doc.size[node];
  for (let child = node + 1; child < stop; child += doc.size[child]) if (doc.kind[child] !== OBJECT) return false;
  const names = (child: number) => {
    const out = new Set<string>();
    for (let inner = child + 1; inner < child + doc.size[child]; inner += doc.size[inner]) out.add(nameOf(doc, inner) as string);
    return out;
  };
  const first = node + 1;
  const shared = names(first);
  return [...names(first + doc.size[first])].some((name) => shared.has(name));
}

// ---- CSV ----

export type Delimiter = "," | ";" | "\t" | "|";

/** Quote a cell when it needs it. */
export function csvField(text: string, delimiter: string): string {
  if (text === "") return "";
  const needs = text.includes(delimiter) || /["\r\n]/.test(text) || text[0] === " " || text[text.length - 1] === " " || text[0] === "\uFEFF";
  return needs ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A cell as CSV has it: numbers keep every digit, null is empty, a list or object is JSON. */
export function csvText(doc: DocIndex, node: number): string {
  if (node < 0) return "";
  const kind = doc.kind[node];
  if (kind === NULL) return "";
  if (kind === TEXT) return textOf(doc, node);
  return kind > ARRAY ? doc.text.slice(doc.start[node], doc.end[node]) : format(doc, "min", { node });
}

export interface CsvOptions {
  delimiter: Delimiter;
  header: boolean;
}

/** Write a table, or the part of it that is shown, as CSV. */
export function writeCsv(doc: DocIndex, table: TableModel, options: CsvOptions, order?: ArrayLike<number>, shown?: readonly number[]): string {
  const { delimiter } = options;
  const columns = shown ?? table.columns.map((_, k) => k);
  const lines: string[] = [];
  const name = table.named ? ["name"] : [];
  while (name.length && table.columns.some((column) => column.key === name[0])) name[0] = `_${name[0]}`;
  if (options.header) lines.push([...name, ...columns.map((k) => table.columns[k].key || "value")].map((key) => csvField(key, delimiter)).join(delimiter));
  const cells = new Int32Array(table.columns.length);
  const count = order ? order.length : table.rows.length;
  for (let k = 0; k < count; k++) {
    const row = table.rows[order ? order[k] : k];
    cellsOf(doc, table, row, cells);
    const fields = columns.map((column) => csvField(csvText(doc, cells[column]), delimiter));
    if (table.named) fields.unshift(csvField(nameOf(doc, row) as string, delimiter));
    lines.push(fields.join(delimiter));
  }
  return lines.join("\n");
}

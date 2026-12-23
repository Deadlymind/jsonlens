import { toDotPath, type PathSegment } from "./paths";
import { compareNumbers, decimal } from "./query";
import { ARRAY, FALSE, NULL, NUMBER, OBJECT, TEXT, TRUE, nameEnd, nameOf, rawOf, textOf, type DocIndex } from "./scan";
import { format, preview } from "./write";

export interface Column {
  /** The way to the cell from the row, joined with dots: no two columns have the same. "" is the row itself. */
  key: string;
  /** The same way in pieces. A place in a list is a number. */
  path: PathSegment[];
  /** Rows with something in this column. See `isBlank`. */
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
  name: PathSegment;
  column: number;
  inner: Map<PathSegment, Branch>;
  /** How many of them are names, not places in a list. */
  names: number;
  /** The object in which this name was met last, and which of its entries it is there. */
  met: number;
  entry: number;
}

const newBranch = (name: PathSegment): Branch => ({ name, column: -1, inner: new Map(), names: 0, met: 0, entry: 0 });

/** Nothing in it: the row has no such value, or it is null or a text without a single letter. */
export const isBlank = (doc: DocIndex, node: number) => node < 0 || doc.kind[node] === NULL || (doc.kind[node] === TEXT && doc.end[node] - doc.start[node] === 2);

/** Is this value taken apart into columns of its own? `depth` counts the names that lead to it. */
const isOpen = (doc: DocIndex, node: number, depth: number, { nested, lists }: TableOptions) => {
  const kind = doc.kind[node];
  return doc.count[node] > 0 && depth <= 12 && ((kind === OBJECT && (nested || depth === 0)) || (kind === ARRAY && (lists || (depth === 0 && nested))));
};

/** Something about a row that a grid cannot show: a name that other rows have, or one that is there twice. */
export type Notice = (what: "missing" | "doubled", name: string) => void;

let objects = 0;

/** Calls `touch` for every cell of a row, with the branch of the column it belongs to. Of a doubled name the last value counts, as in every program. */
function walkRow(doc: DocIndex, row: number, root: Branch, options: TableOptions, touch: (branch: Branch, node: number, path: PathSegment[]) => void, make: boolean, notice?: Notice) {
  const path: PathSegment[] = [];
  const into = (branch: Branch, name: PathSegment): Branch | undefined => {
    let next = branch.inner.get(name);
    if (!next && make) {
      next = newBranch(name);
      branch.inner.set(name, next);
      if (typeof name === "string") branch.names++;
    }
    return next;
  };
  const visit = (node: number, branch: Branch) => {
    if (!isOpen(doc, node, path.length, options)) {
      touch(branch, node, path);
      return;
    }
    const stop = node + doc.size[node];
    if (doc.kind[node] === ARRAY) {
      for (let child = node + 1; child < stop; child += doc.size[child]) {
        const next = into(branch, doc.order[child]);
        if (!next) continue;
        path.push(next.name);
        visit(child, next);
        path.pop();
      }
      return;
    }
    const object = ++objects;
    const branches: Branch[] = [];
    const nodes: number[] = [];
    for (let child = node + 1; child < stop; child += doc.size[child]) {
      const next = into(branch, nameOf(doc, child) as string);
      if (!next) continue;
      if (next.met === object) {
        nodes[next.entry] = child;
        notice?.("doubled", String(next.name));
        continue;
      }
      next.met = object;
      next.entry = nodes.length;
      branches.push(next);
      nodes.push(child);
    }
    if (notice && nodes.length < branch.names) for (const [name, { met }] of branch.inner) if (typeof name === "string" && met !== object) notice("missing", name);
    for (let k = 0; k < nodes.length; k++) {
      path.push(branches[k].name);
      visit(nodes[k], branches[k]);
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
  const root = newBranch("");
  const columns: Column[] = [];
  const limit = options.limit ?? 500;
  const keys = new Set<string>();
  let cut = false;
  const read = (row: number) =>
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
          const key = keyOf(path, keys);
          keys.add(key);
          columns.push({ key, path: [...path], filled: 0, kinds: [0, 0, 0, 0, 0, 0, 0] });
        }
        const column = columns[branch.column];
        if (!isBlank(doc, node)) column.filled++;
        column.kinds[doc.kind[node]]++;
      },
      true,
    );
  // An empty object is a row without any values. It gets a column of its own only when there is nothing else.
  for (const row of rows) if (doc.kind[row] !== OBJECT || doc.count[row]) read(row);
  if (!columns.length) rows.forEach(read);
  return { source, rows: Int32Array.from(rows), named: doc.kind[source] === OBJECT, columns, cut, root, options };
}

/** harbour.lat for the way through two names. A name with a dot stands in quotes, and what is still taken is written out in full. */
function keyOf(path: readonly PathSegment[], taken: ReadonlySet<string>): string {
  const short = path.map((segment) => (typeof segment === "string" && (segment === "" || /[."]/.test(segment)) ? JSON.stringify(segment) : segment)).join(".");
  if (!taken.has(short)) return short;
  let key = toDotPath(path);
  while (taken.has(key)) key += "′";
  return key;
}

/** The value of every column in one row, -1 where the row has none. */
export function cellsOf(doc: DocIndex, table: TableModel, row: number, into = new Int32Array(table.columns.length), notice?: Notice): Int32Array {
  into.fill(-1);
  if (doc.kind[row] === OBJECT && !doc.count[row] && table.root.column < 0) {
    if (notice) for (const name of table.root.inner.keys()) if (typeof name === "string") notice("missing", name);
    return into;
  }
  walkRow(
    doc,
    row,
    table.root,
    table.options,
    (branch, node) => {
      if (branch.column >= 0) into[branch.column] = node;
    },
    false,
    notice,
  );
  return into;
}

/**
 * A row as JSON, without the columns that are hidden. Everything else stays as it is, also what is nested. Null when
 * nothing is left of it.
 */
export function rowText(doc: DocIndex, table: TableModel, row: number, hidden: ReadonlySet<number>): string | null {
  const visit = (node: number, branch: Branch, depth: number): string | null => {
    if (!isOpen(doc, node, depth, table.options)) return hidden.has(branch.column) ? null : format(doc, "min", { node });
    const list = doc.kind[node] === ARRAY;
    const parts: string[] = [];
    const stop = node + doc.size[node];
    for (let child = node + 1; child < stop; child += doc.size[child]) {
      const next = branch.inner.get(list ? doc.order[child] : (nameOf(doc, child) as string));
      const part = next ? visit(child, next, depth + 1) : format(doc, "min", { node: child });
      if (part !== null) parts.push(list ? part : `${doc.text.slice(doc.name[child], nameEnd(doc, child))}:${part}`);
    }
    return parts.length ? (list ? `[${parts.join(",")}]` : `{${parts.join(",")}}`) : null;
  };
  return hidden.size ? visit(row, table.root, 0) : format(doc, "min", { node: row });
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

const NUMERAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/;

/**
 * Turn what was typed under a column into a test: words are searched for, `=` wants exactly this, `!` excludes,
 * `!=` wants anything but exactly this, `>` `>=` `<` `<=` compare. `=` alone finds empty cells, `!` alone filled ones.
 */
export function readFilter(doc: DocIndex, typed: string): Test | null {
  const wanted = typed.trim();
  if (!wanted) return null;
  const isEmpty = (node: number) => isBlank(doc, node);
  if (/^={1,2}$/.test(wanted)) return isEmpty;
  if (/^(?:!={0,2}|<>)$/.test(wanted)) return (node) => !isEmpty(node);
  const exactly = /^(={1,2}|!={1,2}|<>)\s*(.+)$/.exec(wanted);
  if (exactly) {
    const words = exactly[2].toLowerCase();
    const wants = exactly[1][0] === "=";
    const number = NUMERAL.test(exactly[2]) ? exactly[2] : null;
    // 12.50 is the same number as 12.5, however it is written.
    const same = (node: number) => (number !== null && doc.kind[node] === NUMBER ? compareNumbers(rawOf(doc, node), number) === 0 : cellText(doc, node, Infinity).toLowerCase() === words);
    return (node) => (node >= 0 && same(node)) === wants;
  }
  const compare = /^(>=|<=|>|<)\s*(.+)$/.exec(wanted);
  if (compare) {
    const [, sign, text] = compare;
    const number = NUMERAL.test(text) ? text : null;
    const holds = (order: number) => (sign === ">" ? order > 0 : sign === ">=" ? order >= 0 : sign === "<" ? order < 0 : order <= 0);
    return (node) => {
      if (node < 0) return false;
      if (doc.kind[node] === NUMBER) return number !== null && holds(compareNumbers(doc.text.slice(doc.start[node], doc.end[node]), number));
      // Dates and other texts in the order of the alphabet.
      return doc.kind[node] === TEXT && number === null && holds(textOf(doc, node) < text ? -1 : textOf(doc, node) === text ? 0 : 1);
    };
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
  /** The smallest and the largest number as they are written in the document. */
  least: string;
  most: string;
  /** Exact, with every digit. */
  sum: string;
}

/** Adds up numbers as they are written, without rounding any of them. */
class Total {
  /** Sums by the power of ten that they are counted in. Small ones are collected first, that is much faster. */
  private parts = new Map<number, { small: number; large: bigint }>();

  add(written: string): void {
    const { negative, digits, exponent } = decimal(written);
    if (digits === "") return;
    let part = this.parts.get(exponent);
    if (!part) this.parts.set(exponent, (part = { small: 0, large: BigInt(0) }));
    if (digits.length > 15) part.large += BigInt(negative ? `-${digits}` : digits);
    else {
      part.small += negative ? -Number(digits) : Number(digits);
      if (Math.abs(part.small) > 4e15) {
        part.large += BigInt(part.small);
        part.small = 0;
      }
    }
  }

  toString(): string {
    const powers = [...this.parts.keys()].sort((a, b) => a - b);
    if (!powers.length) return "0";
    const [low] = powers;
    let sum = BigInt(0);
    for (const power of powers) {
      const { small, large } = this.parts.get(power) as { small: number; large: bigint };
      // 1e999999999 has more digits than anybody wants to see.
      if (power - low > 5000) return String(powers.reduce((all, one) => all + (Number(this.parts.get(one)?.large) + (this.parts.get(one)?.small ?? 0)) * 10 ** one, 0));
      sum += (large + BigInt(small)) * BigInt(10) ** BigInt(power - low);
    }
    const negative = sum < BigInt(0);
    const digits = (negative ? -sum : sum).toString();
    const sign = negative ? "-" : "";
    if (low >= 0) return low > 400 ? `${sign}${digits}e${low}` : sum === BigInt(0) ? "0" : sign + digits + "0".repeat(low);
    if (-low > 5000) return `${sign}${digits}e${low}`;
    const whole = digits.padStart(1 - low, "0");
    const part = whole.slice(low).replace(/0+$/, "");
    return `${sign}${whole.slice(0, low)}${part ? `.${part}` : ""}`;
  }
}

/** Totals of one column over the rows that are shown. */
export function summarise(doc: DocIndex, table: TableModel, order: ArrayLike<number>, column: number): Summary {
  const cells = new Int32Array(table.columns.length);
  const out: Summary = { filled: 0, empty: 0, numbers: 0, least: "0", most: "0", sum: "0" };
  const total = new Total();
  let least = Infinity;
  let most = -Infinity;
  for (let k = 0; k < order.length; k++) {
    const node = cellsOf(doc, table, table.rows[order[k]], cells)[column];
    if (isBlank(doc, node)) {
      out.empty++;
      continue;
    }
    out.filled++;
    if (doc.kind[node] !== NUMBER) continue;
    const written = rawOf(doc, node);
    const value = Number(written);
    total.add(written);
    if (!out.numbers || value < least || (value === least && compareNumbers(written, out.least) < 0)) {
      least = value;
      out.least = written;
    }
    if (!out.numbers || value > most || (value === most && compareNumbers(written, out.most) > 0)) {
      most = value;
      out.most = written;
    }
    out.numbers++;
  }
  out.sum = total.toString();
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

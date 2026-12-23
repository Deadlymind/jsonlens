import type { Notes } from "./notes";
import { inEnglish, type Said } from "./said";
import { ARRAY, NULL, TEXT, locate, nameOf, scan, textOf, type DocIndex } from "./scan";
import { cellsOf, type TableModel } from "./table";
import { format } from "./write";

/** Why a text could not be read. The YAML parser has sentences of its own, which come with its code. */
export class ForeignError extends Error {
  constructor(
    readonly said: Said,
    readonly line?: number,
    readonly column?: number,
    readonly code?: string,
  ) {
    super(inEnglish(said));
  }
}

/** A number the way JSON writes it. */
export const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/;

export type Delimiter = "," | ";" | "\t" | "|";

// ---- what both directions agree on ----

/** Has this to stand in quotes, whatever it means? */
const needsQuotes = (text: string, delimiter: string) => text.includes(delimiter) || /["\r\n]|^[\s\uFEFF]|\s$/.test(text);
const inQuotes = (text: string) => `"${text.replaceAll('"', '""')}"`;
const isJson = (text: string) => /^[[{]/.test(text) && !scan(text).faults.length;

/** Would this text be taken for a number, a yes or no, nothing at all, a list or an object? In quotes it stays a text. */
const looksTyped = (text: string) => text === "" || JSON_NUMBER.test(text) || /^(?:true|false|null)$/i.test(text) || isJson(text);

/**
 * The names a column name leads through: harbour.lat is `lat` in `harbour`. "No.", "St. Gallen" and "2.5" have a dot
 * for another reason and stay whole.
 */
function partsOf(name: string): string[] {
  const parts = name.split(".");
  return parts.length > 1 && parts.length <= 100 && !JSON_NUMBER.test(name) && parts.every((part) => part !== "" && part.trim() === part) ? parts : [name];
}

/** What the cells of a row become. */
interface Plan {
  name: string;
  /** The column with a value of its own here, or -1. */
  column: number;
  inner: Plan[];
  /** The names are 0, 1, 2 …: a list. */
  list: boolean;
  /** What to write when none of its cells has anything in it. */
  blank: string;
}

function planOf(names: readonly string[], nested: boolean, nothing: string): Plan {
  const make = (name: string): Plan => ({ name, column: -1, inner: [], list: false, blank: nothing });
  const root = make("");
  const known = new Map<Plan, Map<string, Plan>>();
  names.forEach((name, column) => {
    let at = root;
    for (const part of nested ? partsOf(name) : [name]) {
      let inner = known.get(at);
      if (!inner) known.set(at, (inner = new Map()));
      let next = inner.get(part);
      if (!next) {
        inner.set(part, (next = make(part)));
        at.inner.push(next);
      }
      at = next;
    }
    at.column = column;
  });
  const settle = (plan: Plan) => {
    plan.inner.forEach(settle);
    const { inner } = plan;
    if (!inner.length) return;
    plan.list = plan !== root && inner.every(({ name }) => /^(?:0|[1-9]\d{0,8})$/.test(name) && Number(name) < inner.length);
    if (plan.list) inner.sort((a, b) => Number(a.name) - Number(b.name));
    // A column of the same name stands for all of it: an empty cell there means that there is nothing.
    if (plan.column < 0) plan.blank = plan.list ? "[]" : `{${inner.map(({ name, blank }) => `${JSON.stringify(name)}:${blank}`).join(",")}}`;
  };
  settle(root);
  return root;
}

// ---- writing ----

/** Quote a cell when it needs it. */
export const csvField = (text: string, delimiter: string): string => (needsQuotes(text, delimiter) ? inQuotes(text) : text);

export interface CsvOptions {
  delimiter: Delimiter;
  header: boolean;
}

/** A name for a column that has none, and that no other column has. */
export function freeName(wanted: string, taken: (name: string) => boolean): string {
  let name = wanted;
  while (taken(name)) name = `_${name}`;
  return name;
}

/**
 * Write a table, or the part of it that is shown, as CSV. Numbers keep every digit. A text that looks like something
 * else stands in quotes, a list or an object is JSON, null is an empty cell. What then still reads differently is noted.
 */
export function writeCsv(doc: DocIndex, table: TableModel, options: CsvOptions, order?: ArrayLike<number>, shown?: readonly number[], notes?: Notes): string {
  const { delimiter } = options;
  const columns = shown ?? table.columns.map((_, k) => k);
  const taken = (name: string) => table.columns.some(({ path }) => path.join(".") === name);
  const single = freeName("value", taken);
  const heads = columns.map((k) => {
    const { path } = table.columns[k];
    return path.length ? path.join(".") : single;
  });
  const lines: string[] = [];
  if (options.header) {
    const fields = columns.map((k, at) => (table.columns[k].path.length && heads[at] === "" ? '""' : csvField(heads[at], delimiter)));
    if (table.named) fields.unshift(csvField(freeName("name", taken), delimiter));
    lines.push(fields.join(delimiter));
    if (notes) noteNames(table, columns, heads, notes);
  }

  const alone = columns.length + (table.named ? 1 : 0) === 1;
  const inList = columns.map((k) => typeof table.columns[k].path.at(-1) === "number");
  const cells = new Int32Array(table.columns.length);
  const count = order ? order.length : table.rows.length;
  const notice = notes && ((what: "missing" | "doubled", name: string) => notes.add(what, name));
  for (let k = 0; k < count; k++) {
    const row = table.rows[order ? order[k] : k];
    cellsOf(doc, table, row, cells, notice);
    let empty = !table.named;
    const fields = columns.map((column, at) => {
      const node = cells[column];
      if (notes && node >= 0 && !table.columns[column].path.length && options.header) notes.add("single", single);
      // An empty cell in a list means that the list ends there, and an empty line is no row at all.
      if (node < 0 || doc.kind[node] === NULL) return node >= 0 && inList[at] ? "null" : "";
      empty = false;
      if (doc.kind[node] === TEXT) {
        const text = textOf(doc, node);
        // In the only column, any of the usual signs would be taken for the one between the cells.
        if (!looksTyped(text)) return alone && /[,;\t|]/.test(text) ? inQuotes(text) : csvField(text, delimiter);
        if (notes && needsQuotes(text, delimiter)) notes.add("looksLike", text);
        return inQuotes(text);
      }
      return doc.kind[node] > ARRAY ? doc.text.slice(doc.start[node], doc.end[node]) : csvField(format(doc, "min", { node }), delimiter);
    });
    if (empty && (alone || k === count - 1) && fields[0] === "") fields[0] = "null";
    if (table.named) fields.unshift(csvField(nameOf(doc, row) as string, delimiter));
    lines.push(fields.join(delimiter));
  }
  return lines.join("\n");
}

/** Column names that lead somewhere else when the file is read again: `a.b` as one name, or 0 as a name and not a place. */
function noteNames(table: TableModel, columns: readonly number[], heads: readonly string[], notes: Notes): void {
  const root = planOf(heads, true, "null");
  columns.forEach((k, at) => {
    const { path } = table.columns[k];
    if (!path.length) return;
    const parts = partsOf(heads[at]);
    let same = parts.length === path.length;
    let plan = root;
    for (let step = 0; same && step < path.length; step++) {
      same = String(path[step]) === parts[step] && plan.list === (typeof path[step] === "number");
      plan = plan.inner.find(({ name }) => name === parts[step]) ?? plan;
    }
    if (!same) notes.add("names", heads[at]);
  });
}

// ---- reading ----

export interface CsvReading {
  /** "auto" finds it out. */
  delimiter: Delimiter | "auto";
  /** The first row holds the names. */
  header: boolean;
  /** Rebuild nested values from names such as harbour.lat and tags.0. */
  nested: boolean;
  /** Read numbers, true, false and empty cells as such. Otherwise every cell is text. */
  detect: boolean;
}

interface Records {
  cells: string[];
  /** 1 for every cell that stands in quotes. */
  quoted: number[];
  /** Where each row ends in `cells`. */
  ends: number[];
}

/** Take a text apart by the rules of RFC 4180. Empty lines are no rows. With `most`, only the first rows: for a guess. */
function records(text: string, sign: string, most = Infinity): Records {
  const out: Records = { cells: [], quoted: [], ends: [] };
  const { cells, quoted, ends } = out;
  const comma = sign.charCodeAt(0);
  const n = text.length;
  let i = 0;
  while (i < n && ends.length < most) {
    const first = text.charCodeAt(i);
    if (first === 10 || first === 13) {
      i++;
      continue;
    }
    for (;;) {
      const start = i;
      if (text.charCodeAt(i) === 34) {
        let from = i + 1;
        let words = "";
        for (;;) {
          const end = text.indexOf('"', from);
          if (end < 0) {
            // In a sample the end may simply have been cut off.
            if (most !== Infinity) {
              cells.length = quoted.length = ends.at(-1) ?? 0;
              return out;
            }
            throw wrong("This cell starts with a quote that is never closed.", text, start);
          }
          words += text.slice(from, end);
          from = end + 1;
          if (text.charCodeAt(from) !== 34) break;
          words += '"';
          from++;
        }
        i = from;
        while (text.charCodeAt(i) === 32) i++;
        const after = text.charCodeAt(i);
        if (i < n && after !== comma && after !== 10 && after !== 13) {
          if (most === Infinity) throw wrong("There is more text behind the closing quote of this cell. A quote inside a cell is written twice.", text, from);
          return { cells: [], quoted: [], ends: [] };
        }
        cells.push(words);
        quoted.push(1);
      } else {
        let c = text.charCodeAt(i);
        while (i < n && c !== comma && c !== 10 && c !== 13) c = text.charCodeAt(++i);
        cells.push(text.slice(start, i));
        quoted.push(0);
      }
      if (i >= n || text.charCodeAt(i) !== comma) break;
      i++;
    }
    if (text.charCodeAt(i) === 13) i++;
    if (text.charCodeAt(i) === 10) i++;
    ends.push(cells.length);
  }
  return out;
}

function wrong(key: string, text: string, offset: number): ForeignError {
  const { line, column } = locate(text, offset);
  return new ForeignError({ key }, line, column);
}

const SAMPLE = 60_000;

/** The sign that divides the first rows into the same number of cells, more than one. */
function guessDelimiter(text: string): Delimiter {
  const cut = text.length > SAMPLE;
  const sample = text.slice(0, SAMPLE);
  let best: { sign: Delimiter; same: number; width: number; spaced: number } | null = null;
  for (const sign of [",", ";", "\t", "|"] as const) {
    const { ends, quoted, cells } = records(sample, sign, 500);
    const widths = ends.map((end, k) => end - (ends[k - 1] ?? 0));
    if (cut && widths.length > 1) widths.pop();
    if (!widths.length || widths[0] < 2) continue;
    const same = widths.filter((width) => width === widths[0]).length / widths.length;
    // In a sentence there is a space behind the sign.
    const spaced = cells.filter((cell, k) => !quoted[k] && /^\s/.test(cell)).length / cells.length;
    const found = { sign, same, width: widths[0], spaced };
    if (!best || same - spaced > best.same - best.spaced || (same - spaced === best.same - best.spaced && widths[0] > best.width)) best = found;
  }
  return best?.sign ?? ",";
}

/** CSV as JSON text: a list of objects, or a list of lists when there are no names. */
export function csvToJson(source: string, options: CsvReading, notes?: Notes): string {
  let text = source.replace(/^\uFEFF/, "");
  let sign = options.delimiter === "auto" ? null : options.delimiter;
  // Excel writes the separator into a first line of its own.
  const told = /^sep=([,;|\t])(?:\r\n?|\n)/i.exec(text);
  if (told && (sign === null || sign === told[1])) {
    sign = told[1] as Delimiter;
    text = text.slice(told[0].length);
  }
  sign ??= guessDelimiter(text);
  const { cells, quoted, ends } = records(text, sign);
  if (!ends.length) throw new ForeignError({ key: "The CSV document is empty" });

  // Rows without anything in them at the end of a file come from a spreadsheet that was once longer.
  const head = options.header ? 1 : 0;
  const isBare = (row: number) => {
    for (let at = ends[row - 1] ?? 0; at < ends[row]; at++) if (quoted[at] || cells[at].trim() !== "") return false;
    return true;
  };
  let rows = ends.length;
  while (rows > head + 1 && isBare(rows - 1)) rows--;
  if (rows < ends.length) notes?.add("tail", "", "", ends.length - rows);

  // Some programs put quotes around everything. Then they say nothing about a cell.
  const last = ends[rows - 1];
  const start = head ? ends[0] : 0;
  let bareWords = false;
  let bareGaps = false;
  for (let at = start; at < last && !(bareWords && bareGaps); at++) {
    if (quoted[at]) continue;
    if (cells[at] === "") bareGaps = true;
    else bareWords = true;
  }
  let telling = bareWords;
  if (!telling && head) {
    telling = true;
    for (let at = 0; at < start; at++) if (quoted[at] && cells[at] !== "" && !needsQuotes(cells[at], sign)) telling = false;
  }

  /** A cell as JSON, or "" when there is nothing in it. */
  const read = (at: number): string => {
    const cell = cells[at];
    if (cell === "") return quoted[at] && (telling || bareGaps) ? '""' : "";
    if (!options.detect || (quoted[at] && telling && !needsQuotes(cell, sign))) return JSON.stringify(cell);
    if (cell === "null") return cell;
    if (/^(?:true|false)$/i.test(cell)) return cell.toLowerCase();
    if (JSON_NUMBER.test(cell)) {
      if (/[.eE]/.test(cell) || Number.isSafeInteger(Number(cell))) return cell;
      // Account numbers and ids: the next program would round them.
      notes?.add("long", cell);
    } else if (isJson(cell)) return cell;
    return JSON.stringify(cell);
  };
  const nothing = options.detect ? "null" : '""';

  const out: string[] = [];
  if (!head) {
    for (let row = 0; row < rows; row++) {
      const line: string[] = [];
      for (let at = ends[row - 1] ?? 0; at < ends[row]; at++) line.push(read(at) || nothing);
      out.push(`[${line.join(",")}]`);
    }
    return `[${out.join(",")}]`;
  }

  // A row can be wider than the names: keep those cells as well.
  let width = ends[0];
  for (let row = 1; row < rows; row++) {
    const from = ends[row - 1];
    let filled = ends[row] - from;
    while (filled > width && !quoted[from + filled - 1] && cells[from + filled - 1].trim() === "") filled--;
    width = Math.max(width, filled);
  }
  const taken = new Set<string>();
  const names = Array.from({ length: width }, (_, k) => {
    const own = k < ends[0] ? cells[k] : "";
    const kept = k < ends[0] && quoted[k] && telling;
    const wanted = kept ? own : own.trim();
    let name = wanted || (kept ? "" : `column${k + 1}`);
    for (let n = 2; taken.has(name); n++) name = `${wanted || `column${k + 1}`}_${n}`;
    taken.add(name);
    if (name !== wanted) notes?.add("renamed", wanted, name);
    return name;
  });
  const plan = planOf(names, options.nested, nothing);
  const labels = names.map((name) => JSON.stringify(name));

  const line: string[] = new Array<string>(width).fill("");
  let clash = "";
  /** The JSON of a branch, or "" when all of its cells are empty. */
  const build = (at: Plan): string => {
    const own = at.column >= 0 ? line[at.column] : "";
    if (!at.inner.length) return own;
    const parts = at.inner.map(build);
    let filled = parts.length;
    while (filled && !parts[filled - 1]) filled--;
    if (own) {
      if (filled) clash ||= names[at.column];
      return own;
    }
    if (!filled) return "";
    // Empty cells at the end of a list are only the width of another row.
    if (at.list) return `[${parts.slice(0, filled).map((part, k) => part || at.inner[k].blank).join(",")}]`;
    return object(at, parts);
  };
  const object = (at: Plan, parts: string[]) => `{${at.inner.map(({ name, blank }, k) => `${JSON.stringify(name)}:${parts[k] || blank}`).join(",")}}`;

  for (let row = 1; row < rows; row++) {
    const from = ends[row - 1];
    for (let k = 0; k < width; k++) line[k] = from + k < ends[row] ? read(from + k) : "";
    clash = "";
    const made = object(plan, plan.inner.map(build));
    // "a" and "a.b" both have a value: one would hide the other, so this row keeps the names of its columns.
    if (clash) notes?.add("clash", clash);
    out.push(clash ? `{${line.map((cell, k) => `${labels[k]}:${cell || nothing}`).join(",")}}` : made);
  }
  return `[${out.join(",")}]`;
}

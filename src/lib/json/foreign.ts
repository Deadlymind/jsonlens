import Papa from "papaparse";
import { parseAllDocuments } from "yaml";
import { scan } from "./scan";
import type { Delimiter } from "./table";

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

/** Why a text could not be read. YAML messages come with the code of the parser, so that they can be translated. */
export class ForeignError extends Error {
  constructor(
    message: string,
    public line?: number,
    public column?: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** JSON text that is copied as it is: a number with all its digits, or a cell that holds JSON. */
class Written {
  constructor(readonly text: string) {}
}

type Tree = { [name: string]: Tree | Written | null };

/** Write a value as JSON. Whole numbers of any length keep their digits; what JSON does not know becomes null. */
export function jsonText(value: unknown): string {
  const parts: string[] = [];
  const write = (one: unknown) => {
    if (one instanceof Written) parts.push(one.text);
    else if (typeof one === "bigint") parts.push(one.toString());
    else if (typeof one === "number") parts.push(Number.isFinite(one) ? String(one) : "null");
    else if (Array.isArray(one)) {
      parts.push("[");
      one.forEach((item, k) => {
        if (k) parts.push(",");
        write(item);
      });
      parts.push("]");
    } else if (one instanceof Date) parts.push(JSON.stringify(one.toISOString()));
    else if (one instanceof Uint8Array) parts.push(JSON.stringify(Array.from(one, (byte) => byte.toString(16).padStart(2, "0")).join("")));
    else if (one !== null && typeof one === "object") {
      parts.push("{");
      Object.entries(one).forEach(([name, item], k) => {
        parts.push(k ? "," : "", JSON.stringify(name), ":");
        write(item);
      });
      parts.push("}");
    } else parts.push(JSON.stringify(one ?? null) ?? "null");
  };
  write(value);
  return parts.join("");
}

/** YAML as JSON text. Several documents in one file become a list. */
export function yamlToJson(text: string): string {
  // merge: `<<: *anchor` (compose files, pipelines) is applied instead of becoming a name of its own.
  const documents = parseAllDocuments(text, { prettyErrors: true, merge: true, intAsBigInt: true });
  for (const document of documents) {
    const [error] = document.errors;
    if (!error) continue;
    const place = error.linePos?.[0];
    throw new ForeignError(error.message.split("\n")[0].replace(/ at line \d+, column \d+:?$/, ""), place?.line, place?.col, error.code);
  }
  if (!documents.length) throw new ForeignError("The YAML document is empty");
  let values: unknown[];
  try {
    values = documents.map((document) => document.toJS() as unknown);
  } catch (error) {
    throw new ForeignError(error instanceof Error ? error.message : String(error), undefined, undefined, "BAD_ALIAS");
  }
  return jsonText(values.length === 1 ? values[0] : values);
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/;

/** What a cell most probably is. Long rows of digits (account numbers, ids) stay text: other programs would round them. */
function readCell(cell: string): Written | null {
  if (cell === "" || cell === "null") return null;
  if (/^(?:true|false)$/i.test(cell)) return new Written(cell.toLowerCase());
  if (NUMBER.test(cell) && (Number.isSafeInteger(Number(cell)) || /[.eE]/.test(cell))) return new Written(cell);
  if ((cell[0] === "{" || cell[0] === "[") && !scan(cell).faults.length) return new Written(cell);
  return new Written(JSON.stringify(cell));
}

const put = (target: Tree, name: string, value: Tree | Written | null) => Object.defineProperty(target, name, { value, enumerable: true, writable: true, configurable: true });
const isTree = (value: unknown): value is Tree => value !== null && typeof value === "object" && !(value instanceof Written);

/** `harbour.lat` and `tags.0` back to objects and lists. */
function nest(names: string[], cells: (Written | null)[]): unknown {
  const root: Tree = {};
  next: for (let k = 0; k < names.length; k++) {
    const parts = names[k].split(".");
    const cell = cells[k];
    let at = root;
    for (const part of parts.slice(0, -1)) {
      // Only own names count: a column called __proto__.x must not reach any further.
      const inner = Object.hasOwn(at, part) ? at[part] : undefined;
      if (isTree(inner)) at = inner;
      else {
        // An empty cell must not replace what another column has given already.
        if (cell === null && inner !== undefined) continue next;
        const made: Tree = {};
        put(at, part, made);
        at = made;
      }
    }
    const last = parts[parts.length - 1];
    if (cell === null && Object.hasOwn(at, last)) continue;
    put(at, last, cell);
  }
  return withLists(root);
}

/** Objects with the names 0, 1, 2 were lists. Empty cells at their end are only the width of another row. */
function withLists(value: Tree | Written | null): unknown {
  if (!isTree(value)) return value;
  const names = Object.keys(value);
  if (names.length && names.every((name, k) => name === String(k))) {
    const list = names.map((name) => withLists(value[name]));
    while (list.length && list[list.length - 1] === null) list.pop();
    return list;
  }
  const out: Record<string, unknown> = {};
  for (const name of names) Object.defineProperty(out, name, { value: withLists(value[name]), enumerable: true, writable: true, configurable: true });
  return out;
}

/** CSV as JSON text: a list of objects, or a list of lists when there are no names. */
export function csvToJson(text: string, options: CsvReading): string {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { delimiter: options.delimiter === "auto" ? "" : options.delimiter, skipEmptyLines: "greedy" });
  const broken = parsed.errors.find((error) => error.type === "Quotes");
  if (broken) throw new ForeignError(broken.message, broken.row === undefined ? undefined : broken.row + 1);
  const rows = parsed.data;
  if (!rows.length) throw new ForeignError("The CSV document is empty");
  const read = options.detect ? readCell : (cell: string) => new Written(JSON.stringify(cell));
  if (!options.header) return jsonText(rows.map((row) => row.map(read)));

  // A row can be wider than the names: keep those cells as well.
  let width = rows[0].length;
  for (const row of rows) {
    let filled = row.length;
    while (filled > width && row[filled - 1].trim() === "") filled--;
    width = Math.max(width, filled);
  }
  const taken = new Set<string>();
  const names = Array.from({ length: width }, (_, k) => {
    const wanted = (rows[0][k] ?? "").trim() || `column${k + 1}`;
    let name = wanted;
    for (let n = 2; taken.has(name); n++) name = `${wanted}_${n}`;
    taken.add(name);
    return name;
  });
  return jsonText(
    rows.slice(1).map((row) => {
      const cells = names.map((_, k) => read(row[k] ?? ""));
      if (options.nested) return nest(names, cells);
      const record: Tree = {};
      names.forEach((name, k) => put(record, name, cells[k]));
      return record;
    }),
  );
}

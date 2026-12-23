import Papa from "papaparse";
import { parseAllDocuments, stringify as yamlStringify } from "yaml";
import { stringify, type Indent } from "./transform";
import { jsonToTypeScript } from "./typescript";
import { parseStrict } from "./validate";

export type SourceFormat = "json" | "yaml" | "csv";
export type TargetFormat = "json" | "yaml" | "csv" | "typescript";

export interface ConvertOptions {
  indent: Indent;
  /** CSV: column separator. "auto" detects it when reading and writes commas. */
  delimiter: "auto" | "," | ";" | "\t" | "|";
  /** CSV: the first row holds the column names. */
  header: boolean;
  /** CSV: flatten nested objects to dotted columns, and rebuild them when reading. */
  nested: boolean;
  /** CSV: turn numbers, booleans and empty cells into JSON types when reading. */
  inferTypes: boolean;
  /** TypeScript: name of the root interface. */
  rootName: string;
}

export const defaultConvertOptions: ConvertOptions = {
  indent: "2",
  delimiter: "auto",
  header: true,
  nested: true,
  inferTypes: true,
  rootName: "Root",
};

export interface ConvertError {
  message: string;
  yamlCode?: string;
  line?: number;
  column?: number;
}

export type ConvertResult = { ok: true; text: string; note?: string } | { ok: false; error: ConvertError };

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

// ---------- reading ----------

function readYaml(text: string): unknown {
  // merge: `<<: *anchor` (docker-compose, CI files) is applied instead of becoming a key named "<<".
  const docs = parseAllDocuments(text, { prettyErrors: true, merge: true });
  for (const doc of docs) {
    const err = doc.errors[0];
    if (err) {
      const pos = err.linePos?.[0];
      const message = err.message.split("\n")[0].replace(/ at line \d+, column \d+:?$/, "");
      throw { message, yamlCode: err.code, line: pos?.line, column: pos?.col } satisfies ConvertError;
    }
  }
  if (docs.length === 0) throw { message: "The YAML document is empty" } satisfies ConvertError;
  const values = docs.map((d) => d.toJS() as unknown);
  return values.length === 1 ? values[0] : values;
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/;

function inferCell(cell: string): unknown {
  if (cell === "") return null;
  if (cell === "true") return true;
  if (cell === "false") return false;
  if (cell === "null") return null;
  if (NUMBER.test(cell)) {
    const num = Number(cell);
    // Keep long digit strings (ids, card numbers) as text so no precision is lost.
    if (Number.isFinite(num) && (Number.isSafeInteger(num) || cell.includes(".") || /e/i.test(cell))) return num;
    return cell;
  }
  const first = cell[0];
  if (first === "{" || first === "[") {
    try {
      return JSON.parse(cell);
    } catch {
      return cell;
    }
  }
  return cell;
}

/** Turn `{ "a.b": 1, "tags.0": "x" }` back into `{ a: { b: 1 }, tags: ["x"] }`. */
function unflatten(flat: Record<string, unknown>): unknown {
  const root: Record<string, unknown> = {};
  // Only own keys count: a column named `__proto__.x` must not reach Object.prototype.
  const own = (o: Record<string, unknown>, k: string) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  outer: for (const [key, value] of Object.entries(flat)) {
    const parts = key.split(".");
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const next = own(cur, parts[i]);
      if (isPlainObject(next)) cur = next;
      else {
        // An empty cell must not replace a value another column already provided.
        if (value === null && next !== undefined) continue outer;
        const created: Record<string, unknown> = {};
        Object.defineProperty(cur, parts[i], { value: created, enumerable: true, writable: true, configurable: true });
        cur = created;
      }
    }
    const last = parts[parts.length - 1];
    if (value === null && own(cur, last) !== undefined) continue;
    Object.defineProperty(cur, last, { value, enumerable: true, writable: true, configurable: true });
  }
  return arrayify(root);
}

/** Objects whose keys are exactly 0..n-1 came from arrays. Empty branches are dropped. */
function arrayify(node: unknown): unknown {
  if (!isPlainObject(node)) return node;
  const keys = Object.keys(node);
  const isList = keys.length > 0 && keys.every((k, i) => k === String(i));
  if (isList) {
    const list = keys.map((k) => arrayify(node[k]));
    // Rows shorter than the widest row leave trailing empty cells: trim them.
    while (list.length && list[list.length - 1] === null) list.pop();
    return list;
  }
  for (const k of keys) node[k] = arrayify(node[k]);
  return node;
}

function readCsv(text: string, o: ConvertOptions): unknown {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    delimiter: o.delimiter === "auto" ? "" : o.delimiter,
    skipEmptyLines: "greedy",
  });
  const fatal = parsed.errors.find((e) => e.type === "Quotes");
  if (fatal) throw { message: `${fatal.message}`, line: fatal.row !== undefined ? fatal.row + 1 : undefined } satisfies ConvertError;
  const rows = parsed.data;
  if (rows.length === 0) throw { message: "The CSV document is empty" } satisfies ConvertError;
  const cell = (c: string) => (o.inferTypes ? inferCell(c) : c);
  if (!o.header) return rows.map((r) => r.map(cell));
  // A row can be wider than the header: keep those cells (as columnN) instead of dropping them.
  let width = rows[0].length;
  for (const r of rows) {
    let n = r.length;
    while (n > width && r[n - 1].trim() === "") n--;
    if (n > width) width = n;
  }
  const names = Array.from({ length: width }, (_, i) => {
    const h = (rows[0][i] ?? "").trim();
    return h === "" ? `column${i + 1}` : h;
  });
  // A renamed duplicate must not land on a name another column already has (a, a, a_2).
  const used = new Set<string>();
  const unique = names.map((h) => {
    let name = h;
    for (let n = 2; used.has(name); n++) name = `${h}_${n}`;
    used.add(name);
    return name;
  });
  return rows.slice(1).map((r) => {
    const record: Record<string, unknown> = {};
    unique.forEach((h, i) => {
      Object.defineProperty(record, h, { value: cell(r[i] ?? ""), enumerable: true, writable: true, configurable: true });
    });
    return o.nested ? unflatten(record) : record;
  });
}

// ---------- writing ----------

function flatten(value: unknown, prefix: string, out: Record<string, unknown>) {
  if (value !== null && typeof value === "object") {
    const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
    if (entries.length === 0) {
      out[prefix] = Array.isArray(value) ? "[]" : "{}";
      return;
    }
    for (const [k, v] of entries) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix] = value;
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function writeCsv(value: unknown, o: ConvertOptions): { text: string; note?: string } {
  const delimiter = o.delimiter === "auto" ? "," : o.delimiter;
  let rows: unknown[];
  let note: string | undefined;
  if (Array.isArray(value)) rows = value;
  else if (isPlainObject(value)) {
    // A wrapper object around a single list is very common in API responses.
    const lists = Object.entries(value).filter(([, v]) => Array.isArray(v) && v.length > 0 && v.every(isPlainObject));
    if (lists.length === 1) {
      rows = lists[0][1] as unknown[];
      note = `Used the "${lists[0][0]}" array as the rows.`;
    } else {
      rows = [value];
    }
  } else {
    throw { message: "CSV needs an array of objects (or a single object). This document is a single value." } satisfies ConvertError;
  }
  if (rows.length === 0) return { text: "", note: "The array is empty, so there are no rows to write." };

  if (rows.every(Array.isArray)) {
    const data = (rows as unknown[][]).map((r) => r.map(csvCell));
    return { text: Papa.unparse(data, { delimiter, newline: "\n" }), note };
  }

  const fields: string[] = [];
  const known = new Set<string>();
  const records = rows.map((row) => {
    // No prototype: a column named "constructor" or "toString" must read as empty in a row that lacks it.
    const flat: Record<string, unknown> = Object.create(null);
    if (isPlainObject(row)) {
      if (o.nested) flatten(row, "", flat);
      else Object.assign(flat, row);
    } else {
      flat.value = row;
    }
    for (const k of Object.keys(flat)) {
      if (!known.has(k)) {
        known.add(k);
        fields.push(k);
      }
    }
    return flat;
  });
  const data = records.map((r) => fields.map((f) => csvCell(r[f])));
  const body = o.header ? [fields, ...data] : data;
  return { text: Papa.unparse(body, { delimiter, newline: "\n" }), note };
}

// ---------- entry point ----------

/** Whole numbers that are too long for JavaScript keep their digits. Browsers from before 2025 may not hand out the text of a number: there they are rounded. */
const withLongNumbers = (text: string): unknown =>
  JSON.parse(text.replace(/^\uFEFF/, ""), (_, value: unknown, context?: { source?: string }) =>
    typeof value === "number" && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source ?? "") ? BigInt(context?.source ?? "") : value,
  );

export function convert(text: string, from: SourceFormat, to: TargetFormat, options: ConvertOptions): ConvertResult {
  try {
    let value: unknown;
    if (from === "json") {
      const parsed = parseStrict(text);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      value = parsed.value;
    } else if (from === "yaml") {
      value = readYaml(text);
    } else {
      value = readCsv(text, options);
    }

    if (to === "json") return { ok: true, text: stringify(value, options.indent) ?? "null" };
    if (to === "yaml") {
      if (from === "json" && /\d{16}/.test(text)) value = withLongNumbers(text);
      const indent = options.indent === "4" ? 4 : 2;
      // YAML 1.1 quoting: strings such as NO, yes, 2024-01-01 and 1_000 are quoted, so older parsers
      // (PyYAML, Ruby, Ansible) do not read them as booleans, dates or numbers. Still valid YAML 1.2.
      return { ok: true, text: yamlStringify(value, { indent, lineWidth: 0, version: "1.1", compat: "core" }) };
    }
    if (to === "typescript") return { ok: true, text: jsonToTypeScript(value, options.rootName || "Root") };
    const csv = writeCsv(value, options);
    return { ok: true, text: csv.text, note: csv.note };
  } catch (err) {
    if (err && typeof err === "object" && "message" in err && !(err instanceof Error)) {
      return { ok: false, error: err as ConvertError };
    }
    return { ok: false, error: { message: err instanceof Error ? err.message : "Conversion failed" } };
  }
}

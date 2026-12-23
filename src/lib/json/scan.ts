import type { PathSegment } from "./paths";
import { inEnglish, type Said } from "./said";

/** What a value is. From TEXT on it is a single value, below that a container. */
export const OBJECT = 0;
export const ARRAY = 1;
export const TEXT = 2;
export const NUMBER = 3;
export const TRUE = 4;
export const FALSE = 5;
export const NULL = 6;

export interface JsonError {
  /** What is wrong, in plain words. */
  message: string;
  /** The same as a sentence with places, for other languages. */
  said: Said;
  /** Zero-based character offset of the problem. */
  offset: number;
  /** One-based line number. */
  line: number;
  /** One-based column number. */
  column: number;
}

/**
 * A JSON text as a list of values in reading order, kept in typed arrays.
 *
 * Nothing is converted: every value is a pair of offsets into the text, so 12345678901234567890
 * and 1.0 stay exactly as written, repeated names stay visible, and two million values cost tens
 * of megabytes instead of hundreds. The tree, the map, search, queries, tables, edits and
 * comparisons all read this index.
 *
 * The children of `node` are `node + 1`, then each time `child + size[child]`,
 * for as long as that is below `node + size[node]`.
 */
export interface DocIndex {
  readonly text: string;
  /** The text is a row of values (JSON Lines). Value 0 is then the list around them, which has no brackets of its own. */
  readonly lines: boolean;
  /** How many values there are. */
  readonly length: number;
  readonly kind: Uint8Array;
  readonly start: Uint32Array;
  readonly end: Uint32Array;
  /** Where the name of this value starts (its opening quote), or -1. */
  readonly name: Int32Array;
  readonly parent: Int32Array;
  /** Values in this branch, itself included. */
  readonly size: Uint32Array;
  /** Direct children. */
  readonly count: Uint32Array;
  /** Position among its siblings. */
  readonly order: Uint32Array;
  /** Bytes this entry takes without any spacing: name, colon and value, as UTF-8. */
  readonly bytes: Uint32Array;
  /** 1: the value has escapes, 2: the name has. */
  readonly escaped: Uint8Array;
  /** Deepest nesting. A single value is depth 0. */
  readonly depth: number;
  readonly objects: number;
  readonly arrays: number;
  /** The first problems. JSON stops at the first one, JSON Lines goes on with the next line. */
  readonly faults: JsonError[];
  readonly faultCount: number;
  /** How far the text could be read. Equal to its length when everything was. */
  readonly read: number;
}

const MAX_FAULTS = 200;

/** Convert a character offset into a one-based line and column. */
export function locate(text: string, offset: number): { line: number; column: number } {
  const end = Math.min(Math.max(offset, 0), text.length);
  let line = 1;
  let lastBreak = -1;
  let at = text.indexOf("\n");
  while (at !== -1 && at < end) {
    line++;
    lastBreak = at;
    at = text.indexOf("\n", at + 1);
  }
  return { line, column: end - lastBreak };
}

// ---- cold path: what exactly is wrong here ----

type Expected = "value" | "name" | "nameOrEnd" | "colon" | "commaOrEnd" | "nothing" | "text" | "number";

interface Fault {
  said: Said;
  offset: number;
}

const fault = (offset: number, key: string, token?: string): Fault => ({ offset, said: token === undefined ? { key } : { key, vars: { token } } });

/** The sign at this place in quotes, all of it when it is made of two halves such as an emoji. */
const signAt = (text: string, i: number) => `"${String.fromCodePoint(text.codePointAt(i) ?? 0)}"`;

/** Looks like a space or like nothing, and comes along when somebody copies from a web page or a chat. */
const INVISIBLE = /[\u0000-\u001F\u007F-\u00A0\u00AD\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u2064\u3000\uFEFF]/;

const isComment = (text: string, i: number) => text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*");
const COMMENT = "Comments are not allowed in JSON";
const OPEN_LIST = 'Unclosed array: a closing "]" is missing';
const OPEN_OBJECT = 'Unclosed object: a closing "}" is missing';
const LINE_BREAK = "Unterminated string: a string cannot contain a raw line break (use \\n)";
const LEFT_OVER = "Unexpected {token} after the end of the JSON value";

/** Position of the comma before `at`, for reports about a trailing comma. */
function commaBefore(text: string, at: number): number {
  let j = at - 1;
  while (j >= 0 && /\s/.test(text[j])) j--;
  return text[j] === "," ? j : at;
}

function faultInText(text: string, start: number): Fault {
  let i = start + 1;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === 92) {
      const e = text[i + 1];
      if (e === "u") {
        if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) return fault(i, "Invalid \\u escape: it needs four hexadecimal digits");
        i += 6;
      } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
      else if (e === undefined) break;
      else if (e === "\n" || e === "\r") return fault(start, LINE_BREAK);
      else return fault(i, "Invalid escape sequence {token} inside a string", `\\${signAt(text, i + 1).slice(1, -1)}`);
      continue;
    }
    if (c === 10 || c === 13) return fault(start, LINE_BREAK);
    if (c < 32) return fault(i, "Control characters inside a string must be escaped (for example \\t for a tab)");
    i++;
  }
  return fault(start, "Unterminated string: the closing double quote is missing");
}

function faultInNumber(text: string, start: number): Fault {
  const digit = (at: number) => text[at] >= "0" && text[at] <= "9";
  let i = start;
  if (text[i] === "-") i++;
  if (!digit(i)) return fault(i, "A minus sign must be followed by a digit");
  if (text[i] === "0" && digit(i + 1)) return fault(start, "Numbers cannot have leading zeros");
  while (digit(i)) i++;
  if (text[i] === ".") {
    i++;
    if (!digit(i)) return fault(i, "A decimal point must be followed by a digit");
  }
  while (digit(i)) i++;
  i++;
  if (text[i] === "+" || text[i] === "-") i++;
  return fault(i, "An exponent must be followed by a digit");
}

/** "ture", "fales", "nul" or "NULL", but not "test" or "none". */
function isSlipFor(word: string, known: string): boolean {
  if (word[0] !== known[0] || word.length > known.length + 1) return false;
  if (word.length > 1 && known.startsWith(word)) return true;
  const left = [...known];
  for (const letter of word) {
    const at = left.indexOf(letter);
    if (at >= 0) left.splice(at, 1);
  }
  return left.length <= 1;
}

function faultInValue(text: string, i: number): Fault {
  const c = text[i];
  if (c === undefined) return fault(i, "Unexpected end of the document: a value is missing");
  if (isComment(text, i)) return fault(i, COMMENT);
  if (c === "'") return fault(i, "Strings must use double quotes, not single quotes");
  if (c === "," || c === "]" || c === "}") return fault(i, "Expected a value but found {token}", signAt(text, i));
  if (c === "+") return fault(i, 'Numbers cannot start with "+"');
  if (c === ".") return fault(i, "Numbers cannot start with a decimal point (write 0.5, not .5)");
  const word = /^[\p{L}_$][\p{L}\p{M}\p{N}_$]*/u.exec(text.slice(i, i + 40))?.[0];
  if (!word) return fault(i, "Unexpected character {token}", signAt(text, i));
  if (["True", "False", "None", "undefined", "NaN", "Infinity"].includes(word)) return fault(i, "{token} is not valid JSON (use true, false, null or a number)", word);
  const meant = ["true", "false", "null"].find((known) => isSlipFor(word.toLowerCase(), known));
  if (meant) return fault(i, "Unexpected token: did you mean {token}?", meant);
  return fault(i, "Unexpected {token}: text values must be wrapped in double quotes", word);
}

function explain(text: string, expected: Expected, i: number, open: number, inObject: boolean): Fault {
  const c = text[i];
  if (expected === "text") return faultInText(text, i);
  if (expected === "number") return faultInNumber(text, i);
  if (c !== undefined && INVISIBLE.test(c)) return fault(i, "Invisible character {token}: only spaces, tabs and line breaks may stand between values", `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
  switch (expected) {
    case "value":
      if (c === undefined && open >= 0 && !inObject) return fault(open, OPEN_LIST);
      if (c === "]" && open >= 0 && !inObject) return fault(commaBefore(text, i), 'Trailing comma: remove the comma before "]"');
      return faultInValue(text, i);
    case "nameOrEnd":
    case "name":
      if (c === undefined) return fault(open, OPEN_OBJECT);
      if (isComment(text, i)) return fault(i, COMMENT);
      if (c === "'") return fault(i, "Property names must use double quotes, not single quotes");
      if (c === "}") return fault(commaBefore(text, i), 'Trailing comma: remove the comma before "}"');
      if (/[\p{L}_$0-9]/u.test(c)) return fault(i, "Property names must be wrapped in double quotes");
      return fault(i, "Expected a property name in double quotes but found {token}", signAt(text, i));
    case "colon":
      if (c === undefined) return fault(i, 'Unexpected end of the document: ":" and a value are missing');
      if (isComment(text, i)) return fault(i, COMMENT);
      return fault(i, 'Expected ":" after the property name but found {token}', signAt(text, i));
    case "commaOrEnd":
      if (c === undefined) return fault(open, inObject ? OPEN_OBJECT : OPEN_LIST);
      if (isComment(text, i)) return fault(i, COMMENT);
      if (inObject) return c === '"' ? fault(i, "Missing comma between properties") : fault(i, 'Expected "," or "}" but found {token}', signAt(text, i));
      if (c === ":") return fault(i, 'Unexpected ":" in an array. Did you mean to use an object with { }?');
      if (c === "}") return fault(i, 'Expected "," or "]" but found "}"');
      return fault(i, "Missing comma between array items");
    case "nothing":
      if (isComment(text, i)) return fault(i, COMMENT);
      return fault(i, LEFT_OVER, signAt(text, i));
  }
}

// ---- hot path ----

/** Set by `endOfText`: extra UTF-8 bytes beyond one per character, and whether there was a backslash. */
let wide = 0;
let slashes = 0;

/** The offset after the closing quote of the string that opens at `start`, or -1 when it is not valid. */
function endOfText(text: string, start: number): number {
  let i = start + 1;
  let extra = 0;
  let escapes = 0;
  for (;;) {
    const c = text.charCodeAt(i);
    if (c === 34) break;
    if (c === 92) {
      escapes = 1;
      const e = text.charCodeAt(i + 1);
      if (e === 117) {
        for (let k = i + 2; k < i + 6; k++) {
          const h = text.charCodeAt(k);
          if (!((h >= 48 && h <= 57) || (h >= 65 && h <= 70) || (h >= 97 && h <= 102))) return -1;
        }
        i += 6;
      } else if (e === 34 || e === 92 || e === 47 || e === 98 || e === 102 || e === 110 || e === 114 || e === 116) i += 2;
      else return -1;
    } else if (c > 31) {
      // Each half of a surrogate pair stands for two of the pair's four bytes.
      if (c > 127) extra += c < 2048 || (c >= 0xd800 && c <= 0xdfff) ? 1 : 2;
      i++;
    } else return -1; // a control character, or the end of the text
  }
  wide = extra;
  slashes = escapes;
  return i + 1;
}

/** The offset after the number that starts at `start`, or -1 when it is not valid. */
function endOfNumber(text: string, start: number): number {
  let i = start;
  let c = text.charCodeAt(i);
  if (c === 45) c = text.charCodeAt(++i);
  if (c === 48) {
    c = text.charCodeAt(++i);
    if (c >= 48 && c <= 57) return -1;
  } else if (c >= 49 && c <= 57) {
    do c = text.charCodeAt(++i);
    while (c >= 48 && c <= 57);
  } else return -1;
  if (c === 46) {
    c = text.charCodeAt(++i);
    if (!(c >= 48 && c <= 57)) return -1;
    do c = text.charCodeAt(++i);
    while (c >= 48 && c <= 57);
  }
  if (c === 101 || c === 69) {
    c = text.charCodeAt(++i);
    if (c === 43 || c === 45) c = text.charCodeAt(++i);
    if (!(c >= 48 && c <= 57)) return -1;
    do c = text.charCodeAt(++i);
    while (c >= 48 && c <= 57);
  }
  return i;
}

function larger<T extends Uint8Array | Uint32Array | Int32Array>(old: T, room: number): T {
  const next = new (old.constructor as new (n: number) => T)(room);
  next.set(old);
  return next;
}

/**
 * Read a text strictly (RFC 8259) in one pass and without recursion, so depth is no limit.
 * With `lines`, the text is a row of values as in JSON Lines: a broken line is reported and skipped.
 */
export function scan(text: string, lines = false): DocIndex {
  const n = text.length;
  // A zero after the last character: no check ever reads past the end, which would cost the engine its fast path.
  const source = text + "\0";
  let room = Math.max(64, n >> 4);
  let kind = new Uint8Array(room);
  let start = new Uint32Array(room);
  let end = new Uint32Array(room);
  let name = new Int32Array(room);
  let parent = new Int32Array(room);
  let size = new Uint32Array(room);
  let count = new Uint32Array(room);
  let order = new Uint32Array(room);
  let bytes = new Uint32Array(room);
  let escaped = new Uint8Array(room);

  const faults: JsonError[] = [];
  let faultCount = 0;
  let total = 0;
  let objects = 0;
  let arrays = 0;
  let deepest = 0;
  let depth = 0;
  let read = n;

  const top = lines ? 0 : -1;
  if (lines) {
    kind[0] = ARRAY;
    end[0] = n;
    name[0] = -1;
    parent[0] = -1;
    total = 1;
    arrays = 1;
    depth = deepest = 1;
  }

  let i = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  let cur = top;
  // The name read just before a value, and what it costs.
  let nameAt = -1;
  let nameBytes = 0;
  let nameSlashes = 0;
  // Where the current value of a row of values began, to undo it when it is broken.
  let lineAt = 0;
  let lineTotal = total;
  let lineCount = 0;
  let lineBytes = 0;

  let expected: Expected = "value";
  let failed = false;

  document: for (;;) {
    failed = true;
    expected = "value";

    reading: {
      // ---- one value starts here ----
      let c = source.charCodeAt(i);
      while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
      if (cur === top) {
        if (i >= n) {
          if (lines || total > 0) {
            failed = false;
            break document;
          }
          break reading;
        }
        if (lines) {
          lineAt = i;
          lineTotal = total;
          lineCount = count[0];
          lineBytes = bytes[0];
        }
      }

      values: for (;;) {
        // `c` is the first character of a value, or something else entirely.
        if (total === room) {
          room = Math.max(room * 2, 1024);
          kind = larger(kind, room);
          start = larger(start, room);
          end = larger(end, room);
          name = larger(name, room);
          parent = larger(parent, room);
          size = larger(size, room);
          count = larger(count, room);
          order = larger(order, room);
          bytes = larger(bytes, room);
          escaped = larger(escaped, room);
        }
        const node = total;
        const from = i;
        let type: number;
        let cost = nameBytes;
        let flags = nameSlashes;
        expected = "value";
        if (c === 34) {
          i = endOfText(source, from);
          if (i < 0) {
            i = from;
            expected = "text";
            break reading;
          }
          type = TEXT;
          cost += i - from + wide;
          flags |= slashes;
        } else if (c === 123 || c === 91) {
          i++;
          type = c === 123 ? OBJECT : ARRAY;
          cost += 2;
        } else if (c === 45 || (c >= 48 && c <= 57)) {
          i = endOfNumber(source, from);
          if (i < 0) {
            i = from;
            expected = "number";
            break reading;
          }
          type = NUMBER;
          cost += i - from;
        } else if (c === 116 && source.startsWith("true", from)) {
          i += 4;
          type = TRUE;
          cost += 4;
        } else if (c === 102 && source.startsWith("false", from)) {
          i += 5;
          type = FALSE;
          cost += 5;
        } else if (c === 110 && source.startsWith("null", from)) {
          i += 4;
          type = NULL;
          cost += 4;
        } else break reading;

        total++;
        kind[node] = type;
        start[node] = from;
        end[node] = i;
        name[node] = nameAt;
        parent[node] = cur;
        size[node] = 1;
        count[node] = 0;
        order[node] = cur < 0 ? 0 : count[cur]++;
        bytes[node] = cost;
        escaped[node] = flags;
        nameAt = -1;
        nameBytes = 0;
        nameSlashes = 0;

        let closed = true;
        if (type === OBJECT || type === ARRAY) {
          if (++depth > deepest) deepest = depth;
          if (type === OBJECT) objects++;
          else arrays++;
          cur = node;
          c = source.charCodeAt(i);
          while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
          closed = c === (type === OBJECT ? 125 : 93);
          if (!closed && type === ARRAY) continue values;
          expected = "nameOrEnd";
        } else if (cur >= 0) bytes[cur] += cost + (count[cur] > 1 ? 1 : 0);

        // ---- after a value: close what ends here, then a comma, then the next value ----
        while (closed) {
          if (type === OBJECT || type === ARRAY) {
            // `c` is the closing bracket of `cur`.
            i++;
            end[cur] = i;
            size[cur] = total - cur;
            depth--;
            const up = parent[cur];
            if (up >= 0) bytes[up] += bytes[cur] + (count[up] > 1 ? 1 : 0);
            cur = up;
          }
          if (cur === top) {
            if (lines) continue document;
            c = source.charCodeAt(i);
            while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
            failed = i < n;
            expected = "nothing";
            if (failed) break reading;
            break document;
          }
          const inObject = kind[cur] === OBJECT;
          c = source.charCodeAt(i);
          while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
          if (c === 44) {
            c = source.charCodeAt(++i);
            while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
            if (!inObject) continue values;
            expected = "name";
            break;
          }
          if (c !== (inObject ? 125 : 93)) {
            expected = "commaOrEnd";
            break reading;
          }
          type = OBJECT;
        }

        // ---- a name and its colon ----
        if (c !== 34) break reading;
        nameAt = i;
        i = endOfText(source, nameAt);
        if (i < 0) {
          i = nameAt;
          expected = "text";
          break reading;
        }
        nameBytes = i - nameAt + wide + 1;
        nameSlashes = slashes ? 2 : 0;
        c = source.charCodeAt(i);
        while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
        if (c !== 58) {
          expected = "colon";
          break reading;
        }
        c = source.charCodeAt(++i);
        while (c === 32 || c === 10 || c === 13 || c === 9) c = source.charCodeAt(++i);
      }
    }

    // ---- something is wrong at `i` ----
    faultCount++;
    if (faults.length < MAX_FAULTS) {
      const inside = cur > top;
      let found = total === 0 && i >= n && expected === "value" && cur === top ? fault(0, "The document is empty") : explain(text, expected, i, inside ? start[cur] : -1, inside && kind[cur] === OBJECT);
      if (lines) {
        // A line that is cut off runs into the next one: judge it by itself.
        const stop = text.indexOf("\n", lineAt);
        const alone = stop !== -1 && i > stop ? scan(text.slice(lineAt, stop)).faults[0] : undefined;
        if (alone) found = { said: alone.said, offset: alone.offset + lineAt };
      }
      faults.push({ ...found, message: inEnglish(found.said), ...locate(text, found.offset) });
    }
    if (!lines) {
      read = Math.min(i, n);
      break;
    }
    // Drop what was read of this line and go on with the next one.
    total = lineTotal;
    count[0] = lineCount;
    bytes[0] = lineBytes;
    cur = 0;
    depth = 1;
    nameAt = -1;
    nameBytes = 0;
    nameSlashes = 0;
    const next = text.indexOf("\n", lineAt);
    if (next === -1) {
      failed = false;
      break;
    }
    i = next + 1;
  }

  if (failed && !lines) {
    // Everything that is still open ends where reading stopped.
    for (let open = cur; open >= 0; open = parent[open]) {
      end[open] = read;
      size[open] = total - open;
      const up = parent[open];
      if (up >= 0) bytes[up] += bytes[open] + (count[up] > 1 ? 1 : 0);
    }
  }
  if (lines) {
    size[0] = total;
    if (faultCount) {
      objects = arrays = 0;
      for (let node = 0; node < total; node++) {
        if (kind[node] === OBJECT) objects++;
        else if (kind[node] === ARRAY) arrays++;
      }
    }
  }

  return {
    text,
    lines,
    length: total,
    kind: kind.slice(0, total),
    start: start.slice(0, total),
    end: end.slice(0, total),
    name: name.slice(0, total),
    parent: parent.slice(0, total),
    size: size.slice(0, total),
    count: count.slice(0, total),
    order: order.slice(0, total),
    bytes: bytes.slice(0, total),
    escaped: escaped.slice(0, total),
    depth: deepest,
    objects,
    arrays,
    faults,
    faultCount,
    read,
  };
}

/**
 * Read a text the way it was meant: as one JSON value or, when more values follow the first, as JSON Lines.
 * A file called .jsonl or .ndjson is always read line by line.
 */
export function readDocument(text: string, hint: "json" | "lines" | "auto" = "auto"): DocIndex {
  if (hint === "lines") return scan(text, true);
  const doc = scan(text);
  if (hint === "json" || doc.faults[0]?.said.key !== LEFT_OVER) return doc;
  const rows = scan(text, true);
  const read = rows.length ? rows.count[0] : 0;
  return read >= 2 && rows.faultCount <= read / 4 ? rows : doc;
}

// ---- reading values and names ----

export const isContainer = (doc: DocIndex, node: number) => doc.kind[node] <= ARRAY;

/** Where the name that starts at `at` ends, closing quote included. */
export function nameEnd(doc: DocIndex, node: number): number {
  const { text } = doc;
  let i = doc.name[node] + 1;
  if (doc.escaped[node] & 2) {
    while (text.charCodeAt(i) !== 34) i += text.charCodeAt(i) === 92 ? 2 : 1;
    return i + 1;
  }
  return text.indexOf('"', i) + 1;
}

/** Where the whole entry starts: at its name, or at the value when it has none. */
export const entryStart = (doc: DocIndex, node: number) => (doc.name[node] >= 0 ? doc.name[node] : doc.start[node]);

/** The name of a value, or null for the items of a list and for the document itself. */
export function nameOf(doc: DocIndex, node: number): string | null {
  const at = doc.name[node];
  if (at < 0) return null;
  const raw = doc.text.slice(at, nameEnd(doc, node));
  return doc.escaped[node] & 2 ? (JSON.parse(raw) as string) : raw.slice(1, -1);
}

/** The value exactly as written. */
export const rawOf = (doc: DocIndex, node: number) => doc.text.slice(doc.start[node], doc.end[node]);

/** The words of a text value, without quotes and escapes. */
export function textOf(doc: DocIndex, node: number): string {
  const raw = rawOf(doc, node);
  return doc.escaped[node] & 1 ? (JSON.parse(raw) as string) : raw.slice(1, -1);
}

/** The value as a JavaScript value. Numbers become doubles, as in every browser. */
export function valueOf(doc: DocIndex, node: number): unknown {
  if (doc.lines && node === 0) {
    const items: unknown[] = [];
    for (let child = 1; child < doc.length; child += doc.size[child]) items.push(valueOf(doc, child));
    return items;
  }
  return JSON.parse(rawOf(doc, node)) as unknown;
}

export const childrenOf = (doc: DocIndex, node: number): number[] => {
  const out: number[] = [];
  if (doc.kind[node] > ARRAY) return out;
  const stop = node + doc.size[node];
  for (let child = node + 1; child < stop; child += doc.size[child]) out.push(child);
  return out;
};

/** The names and positions that lead from the document to a value. */
export function pathOf(doc: DocIndex, node: number): PathSegment[] {
  const path: PathSegment[] = [];
  for (let at = node; at >= 0 && doc.parent[at] >= 0; at = doc.parent[at]) path.push(nameOf(doc, at) ?? doc.order[at]);
  return path.reverse();
}

/** A place in a list as text: 0, 1, 2, but not "", " 1", "01" or "1e0". */
const isPlace = (text: string) => /^(?:0|[1-9]\d{0,14})$/.test(text);

/** The child with this name (the last one if it is repeated, as every parser does) or position, or -1. */
export function childAt(doc: DocIndex, node: number, segment: PathSegment): number {
  const stop = node + doc.size[node];
  if (doc.kind[node] === ARRAY) {
    const at = typeof segment === "number" || isPlace(segment) ? Number(segment) : -1;
    if (!Number.isInteger(at) || at < 0 || at >= doc.count[node]) return -1;
    let child = node + 1;
    for (let k = 0; k < at; k++) child += doc.size[child];
    return child;
  }
  if (doc.kind[node] !== OBJECT) return -1;
  // A name without escapes stands in the text as it is, also one with half of an emoji in it.
  const name = String(segment);
  const wanted = `"${name}"`;
  const bare = !/["\\\u0000-\u001F]/.test(name);
  let found = -1;
  for (let child = node + 1; child < stop; child += doc.size[child]) {
    if (doc.escaped[child] & 2 ? nameOf(doc, child) === name : bare && doc.text.startsWith(wanted, doc.name[child])) found = child;
  }
  return found;
}

export function nodeAtPath(doc: DocIndex, path: readonly PathSegment[]): number {
  let node = doc.length ? 0 : -1;
  for (const segment of path) {
    if (node < 0) return -1;
    node = childAt(doc, node, segment);
  }
  return node;
}

/** The innermost value whose entry (name included) holds this offset, or -1 in an empty document. */
export function nodeAtOffset(doc: DocIndex, offset: number): number {
  let low = 0;
  let high = doc.length - 1;
  if (high < 0) return -1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (entryStart(doc, middle) <= offset) low = middle;
    else high = middle - 1;
  }
  let node = low;
  while (doc.end[node] < offset && doc.parent[node] >= 0) node = doc.parent[node];
  return node;
}

/** The value that starts exactly at this offset, or -1. */
export function nodeStartingAt(doc: DocIndex, offset: number): number {
  let low = 0;
  let high = doc.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const at = doc.start[middle];
    if (at === offset) return doc.lines && middle === 0 && doc.length > 1 && doc.start[1] === offset ? 1 : middle;
    if (at < offset) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

export const isInside = (doc: DocIndex, node: number, branch: number) => node >= branch && node < branch + doc.size[branch];

export interface Repeated {
  node: number;
  name: string;
}

/** Names that occur more than once in one object. Programs keep only the last one, so this is worth a warning. */
export function repeatedNames(doc: DocIndex, limit = 50): Repeated[] {
  const found: Repeated[] = [];
  const { text, kind, count, size, name, escaped } = doc;
  /** A number for every name: equal names have the same one. Millions of names are not made into texts for this. */
  const sumOf = (child: number): number => {
    let sum = 7;
    if (escaped[child] & 2) {
      const words = nameOf(doc, child) as string;
      for (let k = 0; k < words.length; k++) sum = (Math.imul(sum, 31) + words.charCodeAt(k)) | 0;
      return sum;
    }
    for (let k = name[child] + 1; ; k++) {
      const c = text.charCodeAt(k);
      if (c === 34) return sum;
      sum = (Math.imul(sum, 31) + c) | 0;
    }
  };
  const few = new Int32Array(16);
  const many = new Set<number>();
  for (let node = 0; node < doc.length && found.length < limit; node++) {
    if (kind[node] !== OBJECT || count[node] < 2) continue;
    const stop = node + size[node];
    const small = count[node] <= few.length;
    let known = 0;
    let twins = false;
    many.clear();
    for (let child = node + 1; child < stop && !twins; child += size[child]) {
      const sum = sumOf(child);
      if (small) {
        for (let k = 0; k < known; k++) if (few[k] === sum) twins = true;
        few[known++] = sum;
      } else {
        twins = many.has(sum);
        many.add(sum);
      }
    }
    if (!twins) continue;
    // Two of them look alike: now with the names themselves, because other names can have the same number.
    const names = new Set<string>();
    for (let child = node + 1; child < stop && found.length < limit; child += size[child]) {
      const key = nameOf(doc, child) as string;
      if (names.has(key)) found.push({ node: child, name: key });
      names.add(key);
    }
  }
  return found;
}

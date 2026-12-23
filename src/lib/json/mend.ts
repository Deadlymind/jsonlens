import { applyPatches, type Patch } from "./patches";
import { inEnglish, type Said } from "./said";
import { locate, scan, type JsonError } from "./scan";

/** One change: where it is in the mended text, and the beginning of what stood there before and stands there now. */
export interface Place {
  from: number;
  to: number;
  line: number;
  was: string;
  now: string;
}

export interface Fix {
  /** What was done, in plain words. One entry per kind of fix. */
  what: string;
  /** Somebody may have meant something else: worth a look. The other kinds only change signs around the values. */
  guess: boolean;
  count: number;
  /** The first thousand of them, in order. */
  places: Place[];
}

export interface Mended {
  text: string;
  /** Small changes to the broken text: spacing, order and every digit stay as they were. */
  patches: Patch[];
  fixes: Fix[];
}

export class MendError extends Error {
  constructor(public error: JsonError) {
    super(error.message);
  }
}

class Stuck extends Error {
  constructor(
    readonly offset: number,
    readonly said: Said,
  ) {
    super(inEnglish(said));
  }
}

const stuck = (offset: number, key: string, token?: string) => new Stuck(offset, token === undefined ? { key } : { key, vars: { token } });

const QUOTES_NAME = "added quotes around property names";
const QUOTES_TEXT = "added quotes around unquoted text";
const QUOTES_SINGLE = "converted single quotes to double quotes";
const QUOTES_OTHER = "converted quotes to double quotes";
const LEFT_OPEN = "closed texts left open";
const INNER_QUOTES = "escaped quotes inside texts";
const LINE_BREAKS = "escaped line breaks inside strings";
const ESCAPING = "corrected escape sequences";
const PATHS = "doubled the backslashes in Windows paths";
const JOINED = "joined texts with a plus between them";
const NOTHING = "filled in missing values with null";
const UNKNOWN = "replaced NaN, Infinity and undefined with null";
const LITERAL = "replaced Python or JavaScript literals";
const SLIP = "corrected misspelt true, false and null";
const NUMBERS = "normalised numbers";
const ZEROS = "removed zeros in front of numbers";
const DECIMALS = "replaced decimal commas with points";
const CUT_OFF = "removed an entry that was cut off";
const DOTS = 'removed "..." placeholders';
const CALLS = "unwrapped function calls";
const BEHIND = "removed text after the JSON";
const BRACKETS = "changed brackets that did not match";
const CLOSED = "closed brackets left open";
const AROUND = "removed the code around the JSON";

/** After these a value may not be the one that was meant. */
const GUESSES: ReadonlySet<string> = new Set([UNKNOWN, NOTHING, CUT_OFF, LEFT_OPEN, INNER_QUOTES, ESCAPING, PATHS, LINE_BREAKS, SLIP, ZEROS, DECIMALS, QUOTES_TEXT, DOTS, CALLS, BEHIND, BRACKETS]);

const CLOSING: Record<string, string> = { '"': '"', "'": "'", "`": "`", "\u201C": "\u201D", "\u201D": "\u201D", "\u201E": "\u201C", "\u2018": "\u2019", "\u2019": "\u2019", "\u00AB": "\u00BB" };
const ODD_SPACE = /[\uFEFF\u00A0\u0085\u2000-\u200D\u2028\u2029\u202F\u2060\u3000\v\f]/;
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/;
const LOOSE_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
/** A value that is right as it is, together with what may follow. In an object a digit behind the comma is a decimal comma. */
const PLAIN_WORD = String.raw`(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)`;
const PLAIN_IN_LIST = new RegExp(String.raw`${PLAIN_WORD}(?=[ \t\n\r]*[,}\]])`, "y");
const PLAIN_IN_OBJECT = new RegExp(String.raw`${PLAIN_WORD}(?=[ \t\n\r]*(?:[}\]]|,[ \t\n\r]*["{[]))`, "y");
const LITERALS = new Map([
  ...["true", "True", "TRUE"].map((word) => [word, "true"] as const),
  ...["false", "False", "FALSE"].map((word) => [word, "false"] as const),
  ...["null", "Null", "NULL", "None", "nil", "undefined", "NaN", "nan", "Infinity", "-Infinity"].map((word) => [word, "null"] as const),
]);
const NO_VALUE = /^(?:undefined|nan|-?infinity)$/i;
const SLIPS = new Map([
  ...["tru", "ture", "ttrue", "truee", "trrue"].map((word) => [word, "true"] as const),
  ...["fals", "flase", "fasle", "fales", "flse", "falsee", "faalse"].map((word) => [word, "false"] as const),
  ...["nul", "nulll", "nlul", "nll"].map((word) => [word, "null"] as const),
]);
/** A name without quotes, in any script. */
const BARE_NAME = String.raw`[\p{L}_$][\p{L}\p{M}\p{N}_$-]*`;
/** A name of any kind with its colon, but not the beginning of an address such as https://. */
const NAMED = String.raw`(?:"[^"\n]*"|'[^'\n]*'|${BARE_NAME})\s*:(?!\/\/)`;
const STARTS_NAMED = new RegExp(`^${NAMED}`, "u");
const STARTS_BARE_NAME = new RegExp(`^${BARE_NAME}\\s*:(?!\\/\\/)`, "u");
const COMMA_NAMED = new RegExp(`^\\s*,\\s*${NAMED}`, "u");
/** The same with a comma in front, also with spaces in the name. */
const COMMA_LOOSE_NAME = /^,\s*[\p{L}\p{N}_$][\p{L}\p{M}\p{N}_$ -]{0,60}[:=](?!\/\/)/u;
const VALUE_START = String.raw`(?:["'{[\d-]|true|false|null|True|False|None)`;
const NEXT_NAME = new RegExp(`^[^"\\n]{1,80}"\\s*:\\s*${VALUE_START}`);
/** `export default`, `const data =`, `module.exports =`, `callback(`, `return` and the like. */
const CODE_AROUND = /^(?:export\s+default\s+|return\s+|(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*(?::[^=\n{[]*)?=\s*|[\w$.]+\s*=\s*(?=[{["'(]))/;

const MOST_PLACES = 1000;
/** What may have been meant differently comes first. */
const guessesFirst = (fixes: Map<string, Fix>) => [...fixes.values()].sort((a, b) => Number(b.guess) - Number(a.guess));
/** The beginning of a piece of the text, for a list of changes. */
const short = (text: string, from: number, to: number) => (to - from > 80 ? `${text.slice(from, from + 80).replace(/[\uD800-\uDBFF]$/, "")}…` : text.slice(from, to));

/**
 * Mend "almost JSON": comments, commas, quotes, bare names and words, Python and JavaScript values, code around
 * the JSON, brackets left open, documents cut off in the middle. Every fix is a small patch, never a rewrite.
 * Throws MendError when the text cannot be understood.
 */
export function mend(text: string): Mended {
  const n = text.length;
  let i = 0;
  const changes: (Patch & { what: string[] })[] = [];
  const open: ("{" | "[")[] = [];

  const fix = (what: string | string[], from: number, to: number, insert: string) => {
    changes.push({ what: typeof what === "string" ? [what] : what, from, to, insert });
  };

  // ---- spacing, comments and other things between values ----

  const removeAside = (from: number, to: number, what: string) => {
    let start = from;
    while (start > 0 && (text[start - 1] === " " || text[start - 1] === "\t")) start--;
    let end = to;
    while (text[end] === " " || text[end] === "\t") end++;
    const wholeLine = (start === 0 || text[start - 1] === "\n") && (end === n || text[end] === "\n" || text[end] === "\r");
    if (wholeLine) {
      if (text[end] === "\r") end++;
      if (text[end] === "\n") end++;
      fix(what, start, end, "");
    } else if (end === n || text[end] === "\n" || text[end] === "\r") fix(what, start, to, "");
    else fix(what, from, to, "");
  };

  const skip = () => {
    for (;;) {
      const code = text.charCodeAt(i);
      if ((code > 47 && code < 127) || code === 34 || code === 44 || code === 45) return;
      const c = text[i];
      if (c === undefined) return;
      if (c === " " || c === "\n" || c === "\r" || c === "\t") i++;
      else if (ODD_SPACE.test(c)) {
        let end = i + 1;
        while (end < n && ODD_SPACE.test(text[end])) end++;
        fix("removed invisible characters", i, end, i > 0 && text[i - 1] !== "\n" ? " " : "");
        i = end;
      } else if ((c === "/" && text[i + 1] === "/") || c === "#") {
        const line = text.indexOf("\n", i);
        const end = line === -1 ? n : text[line - 1] === "\r" ? line - 1 : line;
        removeAside(i, end, "removed comments");
        i = end;
      } else if (c === "/" && text[i + 1] === "*") {
        const close = text.indexOf("*/", i + 2);
        const end = close === -1 ? n : close + 2;
        removeAside(i, end, "removed comments");
        i = end;
      } else if (c === "\u2026" || (c === "." && text.startsWith("...", i))) {
        const end = i + (c === "." ? 3 : 1);
        fix(DOTS, i, end, "");
        i = end;
      } else return;
    }
  };

  // ---- texts ----

  /** The quotes on the rest of this line come in pairs, so the one before them may well be an end. */
  const inPairs = (at: number): boolean => {
    let count = 0;
    for (let k = at; k < Math.min(n, at + 4000) && text[k] !== "\n"; k++) if (text[k] === '"' && text[k - 1] !== "\\") count++;
    return count % 2 === 0;
  };

  /** Is the quote at `at` the end of the text, or part of it? Looks at what follows. */
  const endsHere = (at: number, inObject: boolean): boolean => {
    let next = at + 1;
    while (text[next] === " " || text[next] === "\t") next++;
    const c = text[next];
    if (c === undefined || "\n\r}]:;)=#".includes(c) || c in CLOSING) return true;
    if (c === "/") return text[next + 1] === "/" || text[next + 1] === "*";
    const rest = text.slice(next, next + 120);
    if (c === "+") return /^\+\s*["'`]/.test(rest);
    if (c === ",") {
      const after = /^,\s*(.?)/.exec(rest)?.[1] ?? "";
      if (after === "" || after in CLOSING || "{[}]/#,.\u2026".includes(after) || /^,[ \t]*[\r\n]/.test(rest)) return true;
      if (inObject) return COMMA_LOOSE_NAME.test(rest) && (/^,\s*\S+\s*[:=]/.test(rest) || inPairs(next));
      return /^,\s*[^\s,"'}\]]+\s*[,\]]/.test(rest) || (/^,[^,"'{}[\]\n]+(?:[,\]\n]|$)/.test(rest) && inPairs(next));
    }
    // A bare name and its colon: a comma is missing. Anything else is the rest of a sentence.
    if (STARTS_BARE_NAME.test(rest)) return true;
    return next > at + 1 && /^[{[\d-]/.test(rest) && !/["'][^\n]*$/m.test(rest);
  };

  /** A Windows path whose backslashes nobody has doubled: then none of them is an escape. The offset of its closing quote, or -1. */
  const rawPath = (at: number, close: string, inObject: boolean): number => {
    if (!/^(?:[A-Za-z]:|\\\\[\w.$-]+)\\[^\\]/.test(text.slice(at, at + 80)) && !/^[A-Za-z]:\\["']/.test(text.slice(at, at + 4))) return -1;
    let end = at;
    while (end < n && text[end] !== close && text[end] !== "\n") end++;
    if (text[end] !== close) return -1;
    const path = text.slice(at, end);
    if (path.includes("\\\\", 2)) return -1;
    const odd = /\\(?:[^"\\/bfnrtu]|u(?![0-9a-fA-F]{4}))/.test(path);
    return odd || (path.endsWith("\\") && endsHere(end, inObject)) ? end : -1;
  };

  const escaped = (words: string) => JSON.stringify(words).slice(1, -1);

  /** Reads a text, whatever it is quoted with: what belongs between the quotes in JSON, and what had to be done for that. */
  const readText = (isName: boolean): { json: string; what: string[] } => {
    const quote = text[i];
    const close = CLOSING[quote];
    const triple = (quote === '"' || quote === "'") && text.startsWith(quote.repeat(3), i);
    i += triple ? 3 : 1;
    const what = new Set<string>();
    if (triple || quote !== '"') what.add(quote === "'" ? QUOTES_SINGLE : QUOTES_OTHER);
    const inObject = open[open.length - 1] === "{";
    const path = triple ? -1 : rawPath(i, close, inObject);
    if (path >= 0) {
      const json = escaped(text.slice(i, path));
      i = path + 1;
      return { json, what: [...what, PATHS] };
    }
    let json = "";
    let from = i;
    const take = () => {
      json += text.slice(from, i);
    };
    for (;;) {
      if (i >= n) {
        take();
        return { json, what: [...what, LEFT_OPEN] };
      }
      const c = text[i];
      if (triple ? text.startsWith(quote.repeat(3), i) : c === close) {
        if (triple || quote === "`" || endsHere(i, inObject)) {
          take();
          i += triple ? 3 : 1;
          return { json, what: [...what] };
        }
        take();
        // `"unfinished, "b": 2`: this quote opens the next name, the one before the comma was forgotten.
        const kept = json.replace(/\s*,\s*$/, "");
        if (quote === '"' && inObject && !isName && kept !== json && NEXT_NAME.test(text.slice(i + 1, i + 200))) {
          i -= json.length - kept.length;
          return { json: kept, what: [...what, LEFT_OPEN] };
        }
        json += c === '"' ? '\\"' : c;
        what.add(INNER_QUOTES);
        from = ++i;
        continue;
      }
      if (c === '"') {
        take();
        json += '\\"';
        from = ++i;
        continue;
      }
      if (c === "\\") {
        take();
        const e = text[i + 1];
        i += 2;
        if (e === "u" && /^[0-9a-fA-F]{4}/.test(text.slice(i, i + 4))) {
          json += text.slice(i - 2, i + 4);
          i += 4;
        } else if (e === "x" && /^[0-9a-fA-F]{2}/.test(text.slice(i, i + 2))) {
          json += escaped(String.fromCharCode(parseInt(text.slice(i, i + 2), 16)));
          i += 2;
          what.add(ESCAPING);
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) json += `\\${e}`;
        else if (e === undefined) i = n;
        else if (e === "\n" || e === "\r") {
          if (e === "\r" && text[i] === "\n") i++;
          what.add(LINE_BREAKS);
        } else {
          // \' is a quote; an unknown one keeps its backslash.
          json += e === "'" || e === "`" ? e : e === "0" ? "\\u0000" : `\\\\${escaped(e)}`;
          if (e !== close) what.add(ESCAPING);
        }
        from = i;
        continue;
      }
      if (c < " ") {
        take();
        if (c === "\n" || c === "\r") {
          // A name with its colon, a closing bracket or nothing at all on the next line: the quote was forgotten on this one.
          if (!triple && quote !== "`" && /^\s*(?:["'][^"'\n]*["']\s*:|[}\]]|$)/.test(text.slice(i, i + 200))) {
            const kept = json.replace(/[\s,]+$/, "");
            i -= json.length - kept.length;
            return { json: kept, what: [...what, LEFT_OPEN] };
          }
          what.add(LINE_BREAKS);
        } else what.add(ESCAPING);
        json += escaped(c);
        from = ++i;
        continue;
      }
      i++;
    }
  };

  /** The offset behind a text that is right as it is and ends where it seems to, or -1 when it needs a closer look. */
  const plainText = (isName: boolean): number => {
    let at = i + 1;
    for (let c = text.charCodeAt(at); c !== 34; c = text.charCodeAt(++at)) {
      // A backslash, a control character, or the end of the document.
      if (c === 92 || !(c > 31)) return -1;
    }
    const end = at + 1;
    /** What stands behind this place, apart from spaces and line breaks. */
    const next = (): number => {
      for (;;) {
        const c = text.charCodeAt(++at);
        if (c !== 32 && c !== 10 && c !== 13 && c !== 9) return c;
      }
    };
    const behind = next();
    if (isName) return behind === 58 ? end : -1;
    if (behind === 125 || behind === 93) return end;
    if (behind !== 44) return -1;
    const after = next();
    return after === 34 || after === 123 || after === 91 ? end : -1;
  };

  /** A text, or several with a plus between them as in a program. It is only patched when it is not proper JSON. */
  const quoted = (isName: boolean): void => {
    const start = i;
    const plain = text[i] === '"' ? plainText(isName) : -1;
    if (plain >= 0) {
      i = plain;
      return;
    }
    let { json, what } = readText(isName);
    for (;;) {
      const plus = isName ? null : /^\s*\+\s*(?=["'`])/.exec(text.slice(i, i + 200));
      if (!plus) break;
      i += plus[0].length;
      const next = readText(false);
      json += next.json;
      what = [...new Set([...what, ...next.what, JOINED])];
    }
    if (what.length) fix(what, start, i, `"${json}"`);
  };

  const fixText = (from: number, to: number, words: string, what: string) => fix(what, from, to, JSON.stringify(words));

  // ---- values ----

  const endOfBare = (inName: boolean): number => {
    let at = i;
    while (at < n) {
      const c = text[at];
      if (c === "," || c === "\n" || c === "\r" || c === "}" || c === "]" || c === ")") break;
      if (inName && (c === ":" || c === "=" || c === '"' || c === "{" || c === "[")) break;
      const space = text[at - 1] === " " || text[at - 1] === "\t";
      if (space && at > i && (c === "#" || (c === "/" && (text[at + 1] === "/" || text[at + 1] === "*")))) break;
      // The next name of an object without commas.
      if (!inName && space && at > i && (c in CLOSING || STARTS_BARE_NAME.test(text.slice(at, at + 80)))) break;
      at++;
    }
    while (at > i && /\s/.test(text[at - 1])) at--;
    return at;
  };

  const number = (word: string): string | null => {
    if (NUMBER.test(word)) return word;
    if (/^[-+]?0[xX][0-9a-fA-F]+$/.test(word)) return (word[0] === "-" ? "-" : "") + BigInt(word.replace(/^[-+]/, "")).toString();
    if (/^[-+]?\d{1,3}(_\d{3})+$/.test(word)) return number(word.replaceAll("_", ""));
    if (!LOOSE_NUMBER.test(word)) return null;
    // Only the writing changes, never the digits: +5, .5, 5. and 007 become 5, 0.5, 5 and 7.
    const [, minus, whole, fraction, power] = /^([-+]?)(\d*)\.?(\d*)([eE][-+]?\d+)?$/.exec(word) ?? [];
    return `${minus === "-" ? "-" : ""}${whole.replace(/^0+(?=\d)/, "") || "0"}${fraction ? `.${fraction}` : ""}${power ?? ""}`;
  };

  const value = (): void => {
    skip();
    const c = text[i];
    if (c === undefined) {
      fix(NOTHING, n, n, "null");
      return;
    }
    if (c === "{") return object();
    if (c === "[") {
      list("]");
      return;
    }
    if (c in CLOSING) return quoted(false);
    // Most values of a long document are right, and need none of the questions below.
    const plain = open.at(-1) === "{" ? PLAIN_IN_OBJECT : PLAIN_IN_LIST;
    plain.lastIndex = i;
    if (plain.test(text)) {
      i = plain.lastIndex;
      return;
    }
    if (/^[urbURB]{1,2}["']/.test(text.slice(i, i + 3))) {
      const prefix = text[i + 1] === '"' || text[i + 1] === "'" ? 1 : 2;
      fix(AROUND, i, i + prefix, "");
      i += prefix;
      return quoted(false);
    }
    if (c === "(") return brackets();
    const call = /^(?:new\s+)?[A-Za-z_$][\w$.]*\s*\(/.exec(text.slice(i, i + 80));
    if (call) return unwrap(call[0].length);
    if (c === "," || c === "}" || c === "]") {
      fix(NOTHING, i, i, "null");
      return;
    }
    const first = /^[^\s,:{}[\]"'()]+/.exec(text.slice(i, i + 400))?.[0] ?? "";
    const after = text[i + first.length];
    // One number or literal is a value by itself, whatever stands behind it.
    if (first && (after === undefined || /[\s,}\])/#]/.test(after))) {
      const slip = SLIPS.get(first.toLowerCase());
      const literal = LITERALS.get(first) ?? slip;
      const known = literal ?? number(first);
      const alone = known !== null && (/^[-+.\d]/.test(first) || endOfBare(false) === i + first.length || /^\s+["'\w$]+\s*:/.test(text.slice(i + first.length, i + first.length + 80)) || literal !== undefined);
      if (alone) {
        const end = endOfBare(false);
        const phrase = text.slice(i, end);
        // "12 Harbour Street" is an address, not the number 12.
        if (phrase === first || !/^\S+[ \t]+\p{L}/u.test(phrase)) {
          // {"a": 1,5} has a decimal comma: what follows is no name. With three digits it might as well be a thousand.
          const comma = open.at(-1) === "{" && literal === undefined ? /^,(\d+)(?=[ \t]*(?:[}\r\n]|$|,(?!\s*[-\d.]+\s*[,}])))/.exec(text.slice(i + first.length, i + first.length + 60)) : null;
          const thousands = /^[-+]?\d{1,3}(?:\.\d{3})+$/.test(first);
          if (comma && (thousands || /^[-+]?\d+$/.test(first))) {
            const whole = first + comma[0];
            if (comma[1].length === 3 && !thousands) fixText(i, i + whole.length, whole, QUOTES_TEXT);
            else fix(DECIMALS, i, i + whole.length, `${thousands ? (number(first.replaceAll(".", "")) as string) : known}.${comma[1]}`);
            i += whole.length;
            return;
          }
          if (known !== first) fix(slip ? SLIP : literal !== undefined ? (NO_VALUE.test(first) ? UNKNOWN : LITERAL) : /^[-+]?0\d/.test(first) ? ZEROS : NUMBERS, i, i + first.length, known);
          i += first.length;
          return;
        }
      }
    }
    const end = endOfBare(false);
    if (end === i) throw stuck(i, "Unexpected character {token}", `"${c}"`);
    fixText(i, end, text.slice(i, end), QUOTES_TEXT);
    i = end;
  };

  /** ObjectId("5f…"), ISODate("…"), NumberLong(5): keep the first argument. */
  const unwrap = (length: number): void => {
    fix(CALLS, i, i + length, "");
    i += length;
    skip();
    if (text[i] === ")") {
      fix(CALLS, i, i + 1, "null");
      i++;
      return;
    }
    value();
    const end = i;
    let depth = 0;
    while (i < n && !(depth === 0 && text[i] === ")") && text[i] !== "\n") {
      if (text[i] === "(") depth++;
      if (text[i] === ")") depth--;
      i++;
    }
    if (text[i] === ")") i++;
    if (i > end) fix(CALLS, end, i, "");
  };

  /** (1, 2) is a list in Python; ({…}) is only wrapped. */
  const brackets = (): void => {
    const start = i;
    const marks = changes.length;
    const commas = list(")");
    if (commas > 0) return;
    // One value: take the brackets off again.
    for (const change of changes.slice(marks)) {
      if (change.what[0] !== BRACKETS) continue;
      change.insert = "";
      change.what = [AROUND];
    }
    if (i - start < 3) throw stuck(start, "Unexpected character {token}", '"("');
  };

  /**
   * A bracket of the other kind, such as "}" in a list: was our own forgotten, or is this one a slip?
   * It closes something further out only when what follows would then still make sense.
   */
  const closesOuter = (bracket: "{" | "["): boolean => {
    const outer = open.lastIndexOf(bracket);
    if (outer < 0) return false;
    const rest = text.slice(i + 1, i + 200);
    if (!/^\s*,/.test(rest)) return true;
    return outer > 0 && (open[outer - 1] === "{") === COMMA_NAMED.test(rest);
  };

  const list = (closer: "]" | ")"): number => {
    const first = i;
    const before = changes.length;
    if (closer === ")") fix(BRACKETS, i, i + 1, "[");
    i++;
    open.push("[");
    let commas = 0;
    let comma = -1;
    let previous = -1;
    for (;;) {
      skip();
      const c = text[i];
      if (c === undefined || c === "]" || c === ")" || c === "}") {
        if (comma >= 0) fix("removed trailing commas", comma, comma + 1, "");
        open.pop();
        if (c === undefined) closeAtEnd("]", previous);
        else if (c === "}" && closesOuter("{")) fix(CLOSED, previous < 0 ? i : previous, previous < 0 ? i : previous, "]");
        else {
          if (c !== "]") fix(BRACKETS, i, i + 1, "]");
          i++;
        }
        return commas;
      }
      if (c === "," || c === ";") {
        commas++;
        if (comma >= 0 || previous < 0) fix("removed extra commas", i, i + 1, "");
        else if (c === ";") {
          fix("replaced semicolons with commas", i, i + 1, ",");
          comma = i;
        } else comma = i;
        i++;
        continue;
      }
      const marks = changes.length;
      const at = i;
      if (previous >= 0 && comma < 0) fix("added missing commas", previous, previous, ",");
      value();
      const end = i;
      skip();
      if (text[i] === ":") {
        // [1, 2, "c": 3}: the list was over before this name. ["c": 3]: it should have been an object.
        const inObject = open.at(-2) === "{";
        if (previous >= 0 && inObject) {
          changes.length = marks;
          fix(CLOSED, previous, previous, "]");
          i = comma >= 0 ? comma : at;
          open.pop();
          return commas;
        }
        if (previous < 0 && closer === "]") {
          changes.length = before;
          fix(BRACKETS, first, first + 1, "{");
          i = first + 1;
          open[open.length - 1] = "{";
          members("}");
          return commas;
        }
        throw stuck(i, 'Unexpected ":" inside an array');
      }
      previous = end;
      comma = -1;
    }
  };

  const object = (): void => {
    i++;
    open.push("{");
    members("}");
  };

  /** The members of an object, up to its bracket or, for an object whose brackets are missing, to the end. */
  const members = (closer: "}" | null): void => {
    let comma = -1;
    let previous = -1;
    for (;;) {
      skip();
      const c = text[i];
      if (c === undefined || c === "}" || c === "]" || (c === ")" && closer)) {
        if (comma >= 0) fix("removed trailing commas", comma, comma + 1, "");
        open.pop();
        if (closer === null) return;
        if (c === undefined) closeAtEnd("}", previous);
        else if (c === "]" && closesOuter("[")) fix(CLOSED, previous < 0 ? i : previous, previous < 0 ? i : previous, "}");
        else {
          if (c !== "}") fix(BRACKETS, i, i + 1, "}");
          i++;
        }
        return;
      }
      if (c === "," || c === ";") {
        if (comma >= 0 || previous < 0) fix("removed extra commas", i, i + 1, "");
        else {
          if (c === ";") fix("replaced semicolons with commas", i, i + 1, ",");
          comma = i;
        }
        i++;
        continue;
      }
      const start = i;
      const marks = changes.length;
      let shown: string;
      if (c in CLOSING) {
        quoted(true);
        shown = text.slice(start + 1, i - 1);
      } else {
        const end = endOfBare(true);
        if (end === i) throw stuck(i, "Expected a property name but found {token}", `"${c}"`);
        shown = text.slice(i, end);
        fixText(i, end, shown, QUOTES_NAME);
        i = end;
      }
      skip();
      if (i >= n) {
        // Cut off in the middle of a name: that entry never had a value.
        changes.length = marks;
        const from = comma >= 0 ? comma : previous >= 0 ? previous : start;
        fix(CUT_OFF, from, n, "");
        open.pop();
        if (closer) closeAtEnd("}", -1);
        return;
      }
      if (previous >= 0 && comma < 0) fix("added missing commas", previous, previous, ",");
      if (text[i] === ":") i++;
      else if (text[i] === "=") {
        const end = text[i + 1] === ">" ? i + 2 : i + 1;
        fix('replaced "=" with ":"', i, end, ":");
        i = end;
      } else throw stuck(i, 'Expected ":" after the property name "{token}"', shown.slice(0, 40));
      value();
      previous = i;
      comma = -1;
    }
  };

  /** Close a bracket that is still open at the end, on a line of its own when the document is written that way. */
  const closeAtEnd = (bracket: "}" | "]", after: number): void => {
    let end = n;
    while (end > 0 && /\s/.test(text[end - 1])) end--;
    const where = Math.max(end, after);
    const own = /\n([ \t]+)\S[^\n]*$/.test(text.slice(Math.max(0, where - 4000), where));
    const unit = /\n([ \t]+)/.exec(text)?.[1] ?? "";
    fix(CLOSED, where, where, own ? `\n${unit.repeat(open.length)}${bracket}` : bracket);
    i = n;
  };

  // ---- the document ----

  const document = () => {
    // A fence of a chat or a readme around the JSON.
    const fence = /^[^{["'\n]*```[\w-]*[ \t]*\r?\n/.exec(text) ?? /^(?:(?!```)[\s\S]){0,2000}?```(?:json[\w-]*)[ \t]*\r?\n/.exec(text);
    let stop = n;
    if (fence) {
      fix(AROUND, 0, fence[0].length, "");
      i = fence[0].length;
      const close = text.indexOf("```", i);
      if (close >= 0) stop = close;
    }
    skip();
    if (i >= stop) throw stuck(0, "The document is empty");
    const around = CODE_AROUND.exec(text.slice(i, i + 300));
    if (around) {
      fix(AROUND, i, i + around[0].length, "");
      i += around[0].length;
      skip();
    }

    const start = i;
    const marks = changes.length;
    // `"a": 1, "b": 2`: the outer brackets are missing.
    if (STARTS_NAMED.test(text.slice(i, i + 200))) {
      fix("added the missing outer brackets", i, i, "{");
      open.push("{");
      members(null);
      let end = Math.min(i, stop);
      while (end > start && /\s/.test(text[end - 1])) end--;
      fix("added the missing outer brackets", end, end, "}");
      if (i < stop) throw stuck(i, 'Unexpected "{token}" after the end of the value', text[i]);
      return;
    }

    value();
    let previous = i;
    let several = false;
    for (;;) {
      skip();
      if (i >= stop) break;
      const c = text[i];
      if (c === ";" || c === ")" || c === "}" || c === "]") {
        fix(c === ";" || c === ")" ? AROUND : "removed stray brackets", i, i + 1, "");
        i++;
        continue;
      }
      const comma = c === ",";
      const more = comma ? /^,\s*[{["'\d-]/.test(text.slice(i, i + 40)) : c === "{" || c === "[" || (several && c in CLOSING);
      if (comma && !more) {
        fix("removed extra commas", i, i + 1, "");
        i++;
        continue;
      }
      if (!more) {
        // Something was said after the JSON. It goes only when the JSON itself was in brackets.
        if (/[}\]]\s*$/.test(text.slice(start, previous)) && /^[\s\S]{0,4000}$/.test(text.slice(i, stop)) && !/[{}[\]]/.test(text.slice(i, stop))) {
          fix(BEHIND, previous, stop, "");
          i = stop;
          break;
        }
        throw stuck(i, 'Unexpected "{token}" after the end of the value', c);
      }
      if (!several) {
        several = true;
        changes.splice(marks, 0, { what: ["wrapped several top-level values in an array"], from: start, to: start, insert: "[" });
      }
      if (comma) i++;
      else fix("added missing commas", previous, previous, ",");
      value();
      previous = i;
    }
    if (several) fix("wrapped several top-level values in an array", previous, previous, "]");
    if (stop < n) fix(AROUND, stop, n, "");
  };

  const fail = (said: Said, offset: number): MendError => new MendError({ said, message: inEnglish(said), offset, ...locate(text, offset) });

  try {
    document();
  } catch (error) {
    if (error instanceof Stuck) throw fail(error.said, error.offset);
    if (error instanceof RangeError) throw fail({ key: "The document is nested too deeply to repair" }, 0);
    throw error;
  }

  // Patches were collected as they were found. In order of place, an insertion goes before what is removed there.
  const ordered = changes.map((change, k) => ({ ...change, k })).sort((a, b) => a.from - b.from || a.to - b.to || a.k - b.k);
  const patches: Patch[] = [];
  const fixes = new Map<string, Fix>();
  let shift = 0;
  let last = 0;
  const places: { what: string[]; from: number; to: number; was: string }[] = [];
  for (const { from, to, insert, what } of ordered) {
    if (from < last) throw fail({ key: "This document could not be mended" }, from);
    last = to;
    patches.push({ from, to, insert });
    places.push({ what, from: from + shift, to: from + shift + insert.length, was: short(text, from, to) });
    shift += insert.length - (to - from);
  }
  const mended = applyPatches(text, patches);
  const [fault] = scan(mended).faults;
  if (fault) throw fail(fault.said, Math.min(fault.offset, n));

  let line = 1;
  // Looked for once and kept: a long document without line breaks would be read to its end for every place.
  let ending = mended.indexOf("\n");
  for (const { what: kinds, from, to, was } of places) {
    while (ending !== -1 && ending < from) {
      line++;
      ending = mended.indexOf("\n", ending + 1);
    }
    for (const what of kinds) {
      const entry = fixes.get(what) ?? { what, guess: GUESSES.has(what), count: 0, places: [] };
      if (entry.count++ < MOST_PLACES) entry.places.push({ from, to, line, was, now: short(mended, from, to) });
      fixes.set(what, entry);
    }
  }
  return { text: mended, patches, fixes: guessesFirst(fixes) };
}

/**
 * The same for JSON Lines: every broken line is mended by itself, so that the document stays a row of lines.
 * Throws when a value goes over several lines or a line cannot be understood.
 */
export function mendLines(text: string): Mended {
  const patches: Patch[] = [];
  const fixes = new Map<string, Fix>();
  let shift = 0;
  let line = 0;
  for (let from = 0; from <= text.length; ) {
    const stop = text.indexOf("\n", from);
    const end = stop < 0 ? text.length : stop;
    const one = text.slice(from, end);
    line++;
    if (one.trim() !== "" && scan(one).faultCount) {
      let mended: Mended;
      try {
        mended = mend(one);
      } catch (error) {
        if (!(error instanceof MendError)) throw error;
        const { offset } = error.error;
        throw new MendError({ ...error.error, offset: offset + from, ...locate(text, offset + from) });
      }
      for (const patch of mended.patches) patches.push({ from: patch.from + from, to: patch.to + from, insert: patch.insert });
      for (const { what, guess, count, places } of mended.fixes) {
        const entry = fixes.get(what) ?? { what, guess, count: 0, places: [] };
        entry.count += count;
        for (const place of places) if (entry.places.length < MOST_PLACES) entry.places.push({ ...place, from: place.from + from + shift, to: place.to + from + shift, line });
        fixes.set(what, entry);
      }
      shift += mended.text.length - one.length;
    }
    from = end + 1;
  }
  return { text: applyPatches(text, patches), patches, fixes: guessesFirst(fixes) };
}

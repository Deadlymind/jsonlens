import { applyPatches, type Patch } from "./patches";
import { locate, scan, type JsonError } from "./scan";

export interface Fix {
  /** What was done, in plain words. One entry per kind of fix. */
  what: string;
  /** Where in the mended text, in order. */
  places: { from: number; to: number; line: number }[];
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
    message: string,
    public offset: number,
  ) {
    super(message);
  }
}

const CLOSING: Record<string, string> = { '"': '"', "'": "'", "`": "`", "\u201C": "\u201D", "\u201D": "\u201D", "\u201E": "\u201C", "\u2018": "\u2019", "\u2019": "\u2019", "\u00AB": "\u00BB" };
const ODD_SPACE = /[\uFEFF\u00A0\u0085\u2000-\u200D\u2028\u2029\u202F\u2060\u3000\v\f]/;
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/;
const LOOSE_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const LITERALS = new Map([
  ...["true", "True", "TRUE"].map((word) => [word, "true"] as const),
  ...["false", "False", "FALSE"].map((word) => [word, "false"] as const),
  ...["null", "Null", "NULL", "None", "nil", "undefined", "NaN", "nan", "Infinity", "-Infinity"].map((word) => [word, "null"] as const),
]);
const ESCAPES = new Map([
  ["b", "\b"],
  ["f", "\f"],
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
]);
/** `export default`, `const data =`, `module.exports =`, `callback(`, `return` and the like. */
const CODE_AROUND = /^(?:export\s+default\s+|return\s+|(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*(?::[^=\n{[]*)?=\s*|[\w$.]+\s*=\s*(?=[{["'(]))/;

/**
 * Mend "almost JSON": comments, commas, quotes, bare names and words, Python and JavaScript values, code around
 * the JSON, brackets left open, documents cut off in the middle. Every fix is a small patch, never a rewrite.
 * Throws MendError when the text cannot be understood.
 */
export function mend(text: string): Mended {
  const n = text.length;
  let i = 0;
  const changes: (Patch & { what: string })[] = [];
  const open: ("{" | "[")[] = [];

  const fix = (what: string, from: number, to: number, insert: string) => {
    changes.push({ what, from, to, insert });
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
        fix('removed "..." placeholders', i, end, "");
        i = end;
      } else return;
    }
  };

  // ---- texts ----

  /** Is the quote at `at` the end of the text, or part of it? Looks at what follows. */
  const endsHere = (at: number, inObject: boolean): boolean => {
    let next = at + 1;
    while (text[next] === " " || text[next] === "\t") next++;
    const c = text[next];
    if (c === undefined || "\n\r}]:;)=#".includes(c) || c in CLOSING) return true;
    if (c === "/") return text[next + 1] === "/" || text[next + 1] === "*";
    const rest = text.slice(next, next + 120);
    if (c === ",") {
      const after = /^,\s*(.?)/.exec(rest)?.[1] ?? "";
      if (after === "" || after in CLOSING || "{[}]/#,.\u2026".includes(after) || /^,[ \t]*[\r\n]/.test(rest)) return true;
      if (inObject) return /^,\s*[\w$-]+\s*[:=]/.test(rest);
      return /^,\s*[^\s,"'}\]]+\s*[,\]]/.test(rest);
    }
    // A bare name and its colon: a comma is missing. Anything else is the rest of a sentence.
    if (/^[A-Za-z_$][\w$-]*\s*:(?!\/\/)/.test(rest)) return true;
    return next > at + 1 && /^[{[\d-]/.test(rest) && !/["'][^\n]*$/m.test(rest);
  };

  /** Reads a text, whatever it is quoted with, and patches it when it is not proper JSON. */
  const quoted = (isName: boolean): void => {
    const start = i;
    const quote = text[i];
    const close = CLOSING[quote];
    const triple = (quote === '"' || quote === "'") && text.startsWith(quote.repeat(3), i);
    i += triple ? 3 : 1;
    let words = "";
    let what = "";
    const note = (kind: string) => (what ||= kind);
    const inObject = open[open.length - 1] === "{";
    let from = i;
    const take = () => {
      words += text.slice(from, i);
    };
    for (;;) {
      if (i >= n) {
        take();
        fixText(start, n, words, "closed texts left open");
        return;
      }
      const c = text[i];
      if (triple ? text.startsWith(quote.repeat(3), i) : c === close) {
        if (triple || quote === "`" || endsHere(i, inObject)) {
          take();
          i += triple ? 3 : 1;
          break;
        }
        take();
        words += c;
        note("escaped quotes inside texts");
        from = ++i;
        continue;
      }
      if (c === "\\") {
        take();
        const e = text[i + 1];
        i += 2;
        if (e === "u" && /^[0-9a-fA-F]{4}/.test(text.slice(i, i + 4))) {
          words += String.fromCharCode(parseInt(text.slice(i, i + 4), 16));
          i += 4;
        } else if (e === "x" && /^[0-9a-fA-F]{2}/.test(text.slice(i, i + 2))) {
          words += String.fromCharCode(parseInt(text.slice(i, i + 2), 16));
          i += 2;
          note("corrected escape sequences");
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) {
          words += ESCAPES.get(e) ?? e;
        } else if (e === undefined) {
          i = n;
        } else if (e === "\n" || e === "\r") {
          if (e === "\r" && text[i] === "\n") i++;
          note("escaped line breaks inside strings");
        } else {
          // \' is a quote; an unknown one such as C:\Users keeps its backslash.
          words += e === "'" || e === "`" ? e : e === "0" ? "\0" : `\\${e}`;
          note("corrected escape sequences");
        }
        from = i;
        continue;
      }
      if (c === "\n" || c === "\r") {
        // A name with its colon, or a closing bracket, on the next line: the quote was forgotten on this one.
        if (!triple && quote !== "`" && /^\s*(?:["'][^"'\n]*["']\s*:|[}\]])/.test(text.slice(i, i + 200))) {
          take();
          const kept = words.replace(/[\s,]+$/, "");
          const cut = words.length - kept.length;
          i -= cut;
          fixText(start, i, kept, "closed texts left open");
          return;
        }
        note("escaped line breaks inside strings");
      } else if (c < " ") note("corrected escape sequences");
      i++;
    }
    const kind = triple || quote !== '"' ? (quote === "'" ? "converted single quotes to double quotes" : "converted quotes to double quotes") : what;
    if (kind) fixText(start, i, words, kind);
    else if (isName && words === "" && i - start < 2) fixText(start, i, words, "converted quotes to double quotes");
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
      if (!inName && space && at > i && (c in CLOSING || /^[A-Za-z_$][\w$]*\s*:(?!\/\/)/.test(text.slice(at, at + 80)))) break;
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
      fix("filled in missing values with null", n, n, "null");
      return;
    }
    if (c === "{") return object();
    if (c === "[") {
      list("]");
      return;
    }
    if (c in CLOSING) return quoted(false);
    if (/^[urbURB]{1,2}["']/.test(text.slice(i, i + 3))) {
      const prefix = text[i + 1] === '"' || text[i + 1] === "'" ? 1 : 2;
      fix("removed the code around the JSON", i, i + prefix, "");
      i += prefix;
      return quoted(false);
    }
    if (c === "(") return brackets();
    const call = /^(?:new\s+)?[A-Za-z_$][\w$.]*\s*\(/.exec(text.slice(i, i + 80));
    if (call) return unwrap(call[0].length);
    if (c === "," || c === "}" || c === "]") {
      fix("filled in missing values with null", i, i, "null");
      return;
    }
    const first = /^[^\s,:{}[\]"'()]+/.exec(text.slice(i, i + 400))?.[0] ?? "";
    const after = text[i + first.length];
    // One number or literal is a value by itself, whatever stands behind it.
    if (first && (after === undefined || /[\s,}\])/#]/.test(after))) {
      const literal = LITERALS.get(first);
      const known = literal ?? number(first);
      const alone = known !== null && (/^[-+.\d]/.test(first) || endOfBare(false) === i + first.length || /^\s+["'\w$]+\s*:/.test(text.slice(i + first.length, i + first.length + 80)) || literal !== undefined);
      if (alone) {
        const end = endOfBare(false);
        const phrase = text.slice(i, end);
        // "12 Harbour Street" is an address, not the number 12.
        if (phrase === first || !/^\S+[ \t]+[A-Za-z]/.test(phrase)) {
          if (known !== first) fix(literal !== undefined ? "replaced Python or JavaScript literals" : "normalised numbers", i, i + first.length, known);
          i += first.length;
          return;
        }
      }
    }
    const end = endOfBare(false);
    if (end === i) throw new Stuck(`Unexpected character "${c}"`, i);
    fixText(i, end, text.slice(i, end), "added quotes around unquoted text");
    i = end;
  };

  /** ObjectId("5f…"), ISODate("…"), NumberLong(5): keep the first argument. */
  const unwrap = (length: number): void => {
    const what = "unwrapped function calls";
    fix(what, i, i + length, "");
    i += length;
    skip();
    if (text[i] === ")") {
      fix(what, i, i + 1, "null");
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
    if (i > end) fix(what, end, i, "");
  };

  /** (1, 2) is a list in Python; ({…}) is only wrapped. */
  const brackets = (): void => {
    const start = i;
    const marks = changes.length;
    const commas = list(")");
    if (commas > 0) return;
    // One value: take the brackets off again.
    const own = changes.slice(marks).filter((change) => change.what === "changed brackets that did not match");
    for (const change of own) change.insert = "";
    for (const change of own) change.what = "removed the code around the JSON";
    if (i - start < 3) throw new Stuck('Unexpected character "("', start);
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
    const named = /^\s*,\s*(?:"[^"\n]*"|'[^'\n]*'|[A-Za-z_$][\w$-]*)\s*:/.test(rest);
    return outer > 0 && (open[outer - 1] === "{") === named;
  };

  const list = (closer: "]" | ")"): number => {
    const mismatch = "changed brackets that did not match";
    if (closer === ")") fix(mismatch, i, i + 1, "[");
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
        else if (c === "}" && closesOuter("{")) fix("closed brackets left open", previous < 0 ? i : previous, previous < 0 ? i : previous, "]");
        else {
          if (c !== "]") fix(mismatch, i, i + 1, "]");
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
      if (previous >= 0 && comma < 0) fix("added missing commas", previous, previous, ",");
      value();
      previous = i;
      comma = -1;
      skip();
      if (text[i] === ":") throw new Stuck('Unexpected ":" inside an array', i);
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
        else if (c === "]" && closesOuter("[")) fix("closed brackets left open", previous < 0 ? i : previous, previous < 0 ? i : previous, "}");
        else {
          if (c !== "}") fix("changed brackets that did not match", i, i + 1, "}");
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
        if (end === i) throw new Stuck(`Expected a property name but found "${c}"`, i);
        shown = text.slice(i, end);
        fixText(i, end, shown, "added quotes around property names");
        i = end;
      }
      skip();
      if (i >= n) {
        // Cut off in the middle of a name: that entry never had a value.
        changes.length = marks;
        const from = comma >= 0 ? comma : previous >= 0 ? previous : start;
        fix("removed an entry that was cut off", from, n, "");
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
      } else throw new Stuck(`Expected ":" after the property name "${shown.slice(0, 40)}"`, i);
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
    fix("closed brackets left open", where, where, own ? `\n${unit.repeat(open.length)}${bracket}` : bracket);
    i = n;
  };

  // ---- the document ----

  const document = () => {
    // A fence of a chat or a readme around the JSON.
    const fence = /^[^{["'\n]*```[\w-]*[ \t]*\r?\n/.exec(text) ?? /^(?:(?!```)[\s\S]){0,2000}?```(?:json[\w-]*)[ \t]*\r?\n/.exec(text);
    let stop = n;
    if (fence) {
      fix("removed the code around the JSON", 0, fence[0].length, "");
      i = fence[0].length;
      const close = text.indexOf("```", i);
      if (close >= 0) stop = close;
    }
    skip();
    if (i >= stop) throw new Stuck("The document is empty", 0);
    const around = CODE_AROUND.exec(text.slice(i, i + 300));
    if (around) {
      fix("removed the code around the JSON", i, i + around[0].length, "");
      i += around[0].length;
      skip();
    }

    const start = i;
    const marks = changes.length;
    // `"a": 1, "b": 2`: the outer brackets are missing.
    if (/^(?:"[^"\n]*"|'[^'\n]*'|[A-Za-z_$][\w$-]*)\s*:(?!\/\/)/.test(text.slice(i, i + 200))) {
      fix("added the missing outer brackets", i, i, "{");
      open.push("{");
      members(null);
      let end = Math.min(i, stop);
      while (end > start && /\s/.test(text[end - 1])) end--;
      fix("added the missing outer brackets", end, end, "}");
      if (i < stop) throw new Stuck(`Unexpected "${text[i]}" after the end of the value`, i);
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
        fix(c === ";" || c === ")" ? "removed the code around the JSON" : "removed stray brackets", i, i + 1, "");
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
          fix("removed text after the JSON", previous, stop, "");
          i = stop;
          break;
        }
        throw new Stuck(`Unexpected "${c}" after the end of the value`, i);
      }
      if (!several) {
        several = true;
        changes.splice(marks, 0, { what: "wrapped several top-level values in an array", from: start, to: start, insert: "[" });
      }
      if (comma) i++;
      else fix("added missing commas", previous, previous, ",");
      value();
      previous = i;
    }
    if (several) fix("wrapped several top-level values in an array", previous, previous, "]");
    if (stop < n) fix("removed the code around the JSON", stop, n, "");
  };

  const fail = (message: string, offset: number): MendError => new MendError({ message, offset, ...locate(text, offset) });

  try {
    document();
  } catch (error) {
    if (error instanceof Stuck) throw fail(error.message, error.offset);
    if (error instanceof RangeError) throw fail("The document is nested too deeply to repair", 0);
    throw error;
  }

  // Patches were collected as they were found. In order of place, an insertion goes before what is removed there.
  const ordered = changes.map((change, k) => ({ ...change, k })).sort((a, b) => a.from - b.from || a.to - b.to || a.k - b.k);
  const patches: Patch[] = [];
  const fixes = new Map<string, Fix>();
  let shift = 0;
  let last = 0;
  const places: { what: string; from: number; to: number }[] = [];
  for (const { from, to, insert, what } of ordered) {
    if (from < last) throw fail("This document could not be mended", from);
    last = to;
    patches.push({ from, to, insert });
    places.push({ what, from: from + shift, to: from + shift + insert.length });
    shift += insert.length - (to - from);
  }
  const mended = applyPatches(text, patches);
  const [fault] = scan(mended).faults;
  if (fault) throw fail(fault.message, Math.min(fault.offset, n));

  let line = 1;
  let counted = 0;
  for (const { what, from, to } of places) {
    for (let at = mended.indexOf("\n", counted); at !== -1 && at < from; at = mended.indexOf("\n", at + 1)) {
      line++;
      counted = at + 1;
    }
    const entry = fixes.get(what) ?? { what, places: [] };
    if (entry.places.length < 500) entry.places.push({ from, to, line });
    fixes.set(what, entry);
  }
  return { text: mended, patches, fixes: [...fixes.values()] };
}

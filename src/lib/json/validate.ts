export interface JsonError {
  /** Human readable explanation of what is wrong. */
  message: string;
  /** Zero-based character offset of the problem. */
  offset: number;
  /** One-based line number. */
  line: number;
  /** One-based column number. */
  column: number;
}

/** Convert a character offset into a one-based line and column. */
export function locate(text: string, offset: number): { line: number; column: number } {
  const end = Math.min(Math.max(offset, 0), text.length);
  let line = 1;
  let lastBreak = -1;
  let idx = text.indexOf("\n");
  while (idx !== -1 && idx < end) {
    line++;
    lastBreak = idx;
    idx = text.indexOf("\n", idx + 1);
  }
  return { line, column: end - lastBreak };
}

class Fail extends Error {
  constructor(
    message: string,
    public offset: number,
  ) {
    super(message);
  }
}

function describe(ch: string | undefined): string {
  if (ch === undefined) return "the end of the document";
  if (ch === "\n") return "a line break";
  if (ch === "\t") return "a tab";
  if (ch === " ") return "a space";
  return `"${ch}"`;
}

/**
 * A strict RFC 8259 scanner. It does not build a value: it only walks the text
 * and reports the first thing that is not valid JSON, with a message written
 * for people. Used after `JSON.parse` has already failed, because engine error
 * messages differ between browsers and some give no position at all.
 */
export function findJsonError(text: string): JsonError | null {
  let i = 0;
  const n = text.length;

  const ws = () => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9) i++;
      else break;
    }
  };

  const commentHint = () => {
    if (text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      throw new Fail("Comments are not allowed in JSON", i);
    }
  };

  const string = () => {
    // text[i] === '"'
    const start = i;
    i++;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 34) {
        i++;
        return;
      }
      if (c === 92) {
        const e = text[i + 1];
        if (e === "u") {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Fail("Invalid \\u escape: it needs four hexadecimal digits", i);
          i += 6;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) {
          i += 2;
        } else {
          throw new Fail(`Invalid escape sequence \\${e ?? ""} inside a string`, i);
        }
        continue;
      }
      if (c < 32) {
        if (c === 10 || c === 13) throw new Fail("Unterminated string: a string cannot contain a raw line break (use \\n)", start);
        throw new Fail("Control characters inside a string must be escaped (for example \\t for a tab)", i);
      }
      i++;
    }
    throw new Fail("Unterminated string: the closing double quote is missing", start);
  };

  const number = () => {
    const start = i;
    if (text[i] === "-") i++;
    if (text[i] === "0") {
      i++;
      if (i < n && text[i] >= "0" && text[i] <= "9") throw new Fail("Numbers cannot have leading zeros", start);
    } else if (text[i] >= "1" && text[i] <= "9") {
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
    } else {
      throw new Fail(`Expected a digit after "-" but found ${describe(text[i])}`, i);
    }
    if (text[i] === ".") {
      i++;
      if (!(text[i] >= "0" && text[i] <= "9")) throw new Fail("A decimal point must be followed by a digit", i);
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
    }
    if (text[i] === "e" || text[i] === "E") {
      i++;
      if (text[i] === "+" || text[i] === "-") i++;
      if (!(text[i] >= "0" && text[i] <= "9")) throw new Fail("An exponent must be followed by a digit", i);
      while (i < n && text[i] >= "0" && text[i] <= "9") i++;
    }
  };

  const literal = (word: string) => {
    if (text.startsWith(word, i)) {
      i += word.length;
      return;
    }
    throw new Fail(`Unexpected token: did you mean ${word}?`, i);
  };

  const value = () => {
    ws();
    if (i >= n) throw new Fail("Unexpected end of the document: a value is missing", i);
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "-" || (c >= "0" && c <= "9")) return number();
    if (c === "t") return literal("true");
    if (c === "f") return literal("false");
    if (c === "n") return literal("null");
    commentHint();
    if (c === "'") throw new Fail("Strings must use double quotes, not single quotes", i);
    if (c === "," || c === "]" || c === "}") throw new Fail(`Expected a value but found ${describe(c)}`, i);
    if (c === "+") throw new Fail('Numbers cannot start with "+"', i);
    if (c === ".") throw new Fail("Numbers cannot start with a decimal point (write 0.5, not .5)", i);
    if (/[A-Za-z_$]/.test(c)) {
      const word = /^[A-Za-z_$][\w$]*/.exec(text.slice(i, i + 40))?.[0] ?? c;
      if (word === "True" || word === "False" || word === "None" || word === "undefined" || word === "NaN" || word === "Infinity") {
        throw new Fail(`${word} is not valid JSON (use true, false, null or a number)`, i);
      }
      throw new Fail(`Unexpected ${word}: text values must be wrapped in double quotes`, i);
    }
    throw new Fail(`Unexpected character ${describe(c)}`, i);
  };

  const object = () => {
    const open = i;
    i++;
    ws();
    if (text[i] === "}") {
      i++;
      return;
    }
    for (;;) {
      ws();
      if (i >= n) throw new Fail('Unclosed object: a closing "}" is missing', open);
      const c = text[i];
      if (c !== '"') {
        commentHint();
        if (c === "'") throw new Fail("Property names must use double quotes, not single quotes", i);
        if (c === "}") throw new Fail('Trailing comma: remove the comma before "}"', lastComma(i));
        if (/[A-Za-z_$0-9]/.test(c)) throw new Fail("Property names must be wrapped in double quotes", i);
        throw new Fail(`Expected a property name in double quotes but found ${describe(c)}`, i);
      }
      string();
      ws();
      if (text[i] !== ":") {
        commentHint();
        throw new Fail(`Expected ":" after the property name but found ${describe(text[i])}`, i);
      }
      i++;
      value();
      ws();
      const d = text[i];
      if (d === ",") {
        i++;
        continue;
      }
      if (d === "}") {
        i++;
        return;
      }
      if (i >= n) throw new Fail('Unclosed object: a closing "}" is missing', open);
      commentHint();
      if (d === '"') throw new Fail("Missing comma between properties", i);
      throw new Fail(`Expected "," or "}" but found ${describe(d)}`, i);
    }
  };

  const array = () => {
    const open = i;
    i++;
    ws();
    if (text[i] === "]") {
      i++;
      return;
    }
    for (;;) {
      ws();
      if (i >= n) throw new Fail('Unclosed array: a closing "]" is missing', open);
      if (text[i] === "]") throw new Fail('Trailing comma: remove the comma before "]"', lastComma(i));
      value();
      ws();
      const d = text[i];
      if (d === ",") {
        i++;
        continue;
      }
      if (d === "]") {
        i++;
        return;
      }
      if (i >= n) throw new Fail('Unclosed array: a closing "]" is missing', open);
      commentHint();
      if (d === ":" ) throw new Fail('Unexpected ":" in an array. Did you mean to use an object with { }?', i);
      if (d === "}") throw new Fail('Expected "," or "]" but found "}"', i);
      throw new Fail("Missing comma between array items", i);
    }
  };

  /** Position of the comma that precedes offset `at`, for trailing comma reports. */
  const lastComma = (at: number) => {
    let j = at - 1;
    while (j >= 0 && /\s/.test(text[j])) j--;
    return text[j] === "," ? j : at;
  };

  try {
    ws();
    if (i >= n) throw new Fail("The document is empty", 0);
    value();
    ws();
    if (i < n) {
      commentHint();
      throw new Fail(`Unexpected ${describe(text[i])} after the end of the JSON value`, i);
    }
    return null;
  } catch (err) {
    if (err instanceof Fail) {
      return { message: err.message, offset: err.offset, ...locate(text, err.offset) };
    }
    if (err instanceof RangeError) {
      return { message: "The document is nested too deeply to check", offset: 0, line: 1, column: 1 };
    }
    throw err;
  }
}

/** Parse strictly. Uses the native parser for speed and the scanner for the error report. */
export function parseStrict(text: string): { ok: true; value: unknown } | { ok: false; error: JsonError } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    const found = findJsonError(text);
    if (found) return { ok: false, error: found };
    // The scanner accepted it but the engine did not (extremely deep nesting, for example).
    return {
      ok: false,
      error: { message: err instanceof Error ? err.message : "Could not parse this document", offset: 0, line: 1, column: 1 },
    };
  }
}

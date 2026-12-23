import { locate, type JsonError } from "./validate";

export interface RepairResult {
  value: unknown;
  /** What was tolerated, in plain words, for the summary shown to the user. */
  fixes: string[];
}

/**
 * A number with the digits it was written with, so that 12345678901234567890 and 1.50 stay what they are.
 * Browsers from before 2025 may not know rawJSON: there it is rounded.
 */
function asWritten(word: string): unknown {
  const { rawJSON } = JSON as { rawJSON?: (text: string) => unknown };
  return rawJSON && String(Number(word)) !== word ? rawJSON(word) : Number(word);
}

class RepairFail extends Error {
  constructor(
    message: string,
    public offset: number,
  ) {
    super(message);
  }
}

/**
 * A forgiving parser for "almost JSON": comments, trailing and missing commas,
 * single or curly quotes, unquoted keys, Python and JavaScript literals,
 * hexadecimal numbers and brackets left open at the end of the document.
 * Throws a JsonError-shaped object when the text cannot be understood.
 */
export function repairJson(text: string): RepairResult {
  let i = 0;
  const n = text.length;
  const fixes = new Set<string>();

  const skip = () => {
    for (;;) {
      const c = text[i];
      if (c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\uFEFF" || c === "\u00A0") {
        i++;
      } else if (c === "/" && text[i + 1] === "/") {
        fixes.add("removed comments");
        const end = text.indexOf("\n", i);
        i = end === -1 ? n : end;
      } else if (c === "/" && text[i + 1] === "*") {
        fixes.add("removed comments");
        const end = text.indexOf("*/", i + 2);
        i = end === -1 ? n : end + 2;
      } else if (c === "#" ) {
        fixes.add("removed comments");
        const end = text.indexOf("\n", i);
        i = end === -1 ? n : end;
      } else {
        break;
      }
    }
  };

  const QUOTES: Record<string, string> = { '"': '"', "'": "'", "`": "`", "\u201C": "\u201D", "\u2018": "\u2019", "\u201D": "\u201D", "\u2019": "\u2019" };

  const string = (): string => {
    const open = text[i];
    const close = QUOTES[open];
    if (open !== '"') fixes.add(open === "'" ? "converted single quotes to double quotes" : "converted quotes to double quotes");
    const start = i;
    i++;
    let out = "";
    while (i < n) {
      const c = text[i];
      if (c === close || (open !== '"' && open !== "'" && open !== "`" && c === open)) {
        i++;
        return out;
      }
      if (c === "\\") {
        const e = text[i + 1];
        i += 2;
        switch (e) {
          case "n": out += "\n"; break;
          case "t": out += "\t"; break;
          case "r": out += "\r"; break;
          case "b": out += "\b"; break;
          case "f": out += "\f"; break;
          case "0": out += "\0"; break;
          case "u": {
            const hex = text.slice(i, i + 4);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              i += 4;
            } else {
              out += "u";
            }
            break;
          }
          case "x": {
            const hex = text.slice(i, i + 2);
            if (/^[0-9a-fA-F]{2}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              i += 2;
            } else {
              out += "x";
            }
            break;
          }
          case "\n": break;
          case "\r": if (text[i] === "\n") i++; break;
          case undefined: break;
          default: out += e;
        }
        continue;
      }
      if (c === "\n" || c === "\r") fixes.add("escaped line breaks inside strings");
      out += c;
      i++;
    }
    throw new RepairFail("A string is never closed", start);
  };

  const bareWord = (): string => {
    const start = i;
    while (i < n && !/[\s,:{}\[\]"']/.test(text[i]) && !(text[i] === "/" && (text[i + 1] === "/" || text[i + 1] === "*"))) i++;
    return text.slice(start, i);
  };

  const value = (): unknown => {
    skip();
    if (i >= n) throw new RepairFail("A value is missing at the end of the document", i);
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c in QUOTES) return string();
    const start = i;
    const word = bareWord();
    if (word === "") throw new RepairFail(`Unexpected character "${c}"`, i);
    switch (word) {
      case "true": return true;
      case "false": return false;
      case "null": return null;
      case "True": case "TRUE": fixes.add("replaced Python or JavaScript literals"); return true;
      case "False": case "FALSE": fixes.add("replaced Python or JavaScript literals"); return false;
      case "None": case "NULL": case "undefined": case "NaN": case "Infinity": case "-Infinity": case "nil":
        fixes.add("replaced Python or JavaScript literals");
        return null;
    }
    if (/^[-+]?0[xX][0-9a-fA-F]+$/.test(word)) {
      fixes.add("normalised numbers");
      // Number("-0x1F") is NaN: read the digits, then apply the sign.
      const hex = Number(word.replace(/^[-+]/, ""));
      return word[0] === "-" ? -hex : hex;
    }
    if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(word)) {
      const strict = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(word);
      if (!strict) fixes.add("normalised numbers");
      const num = Number(word.replace(/^\+/, ""));
      if (Number.isFinite(num)) return strict ? asWritten(word) : num;
    }
    // An unquoted word used as a value becomes a string.
    i = start + word.length;
    fixes.add("added quotes around unquoted text");
    return word;
  };

  const key = (): string => {
    const c = text[i];
    if (c in QUOTES) return string();
    const word = bareWord();
    if (word === "") throw new RepairFail(`Expected a property name but found "${c}"`, i);
    fixes.add("added quotes around property names");
    return word;
  };

  const object = (): unknown => {
    const open = i;
    i++;
    const out: Record<string, unknown> = {};
    for (;;) {
      skip();
      if (i >= n) {
        fixes.add("closed brackets left open");
        return out;
      }
      if (text[i] === "}") {
        i++;
        return out;
      }
      if (text[i] === ",") {
        fixes.add("removed extra commas");
        i++;
        continue;
      }
      if (text[i] === "]") throw new RepairFail('Found "]" where "}" was expected', i);
      const k = key();
      skip();
      if (text[i] === ":" || text[i] === "=") {
        if (text[i] === "=") fixes.add('replaced "=" with ":"');
        i++;
        if (text[i] === ">") i++;
      } else {
        throw new RepairFail(`Expected ":" after the property name "${k.slice(0, 40)}"`, i >= n ? open : i);
      }
      const v = value();
      Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
      skip();
      if (text[i] === ",") {
        i++;
        skip();
        if (text[i] === "}") fixes.add("removed trailing commas");
      } else if (text[i] === ";") {
        fixes.add("removed extra commas");
        i++;
      } else if (i < n && text[i] !== "}") {
        if (text[i] === "]") throw new RepairFail('Found "]" where "}" was expected', i);
        fixes.add("added missing commas");
      }
    }
  };

  const array = (): unknown => {
    i++;
    const out: unknown[] = [];
    for (;;) {
      skip();
      if (i >= n) {
        fixes.add("closed brackets left open");
        return out;
      }
      if (text[i] === "]") {
        i++;
        return out;
      }
      if (text[i] === ",") {
        fixes.add("removed extra commas");
        i++;
        continue;
      }
      if (text[i] === "}") throw new RepairFail('Found "}" where "]" was expected', i);
      out.push(value());
      skip();
      if (text[i] === ",") {
        i++;
        skip();
        if (text[i] === "]") fixes.add("removed trailing commas");
      } else if (i < n && text[i] !== "]") {
        if (text[i] === "}" || text[i] === ":") throw new RepairFail(`Unexpected "${text[i]}" inside an array`, i);
        fixes.add("added missing commas");
      }
    }
  };

  const fail = (message: string, offset: number): JsonError => ({ message, offset, ...locate(text, offset) });

  try {
    skip();
    if (i >= n) throw new RepairFail("The document is empty", 0);
    const first = value();
    skip();
    if (i < n) {
      // Several top-level values in a row (JSON Lines, or a log of objects) become an array.
      if (text[i] === "{" || text[i] === "[" || text[i] === ",") {
        const all = [first];
        while (i < n) {
          if (text[i] === ",") {
            i++;
            skip();
            continue;
          }
          all.push(value());
          skip();
        }
        fixes.add("wrapped several top-level values in an array");
        return { value: all, fixes: [...fixes] };
      }
      throw new RepairFail(`Unexpected "${text[i]}" after the end of the value`, i);
    }
    return { value: first, fixes: [...fixes] };
  } catch (err) {
    if (err instanceof RepairFail) throw fail(err.message, err.offset);
    if (err instanceof RangeError) throw fail("The document is nested too deeply to repair", 0);
    throw err;
  }
}

import type { Token, Tone } from "./write";

// Colours for the other notations, line by line. A colour says what a value is and nothing else, as everywhere in this app.

const colouring = (pieces: RegExp, tones: readonly Tone[]) => (line: string): Token[] =>
  Array.from(line.matchAll(pieces), (match) => {
    const group = match.findIndex((part, k) => k > 0 && part !== undefined);
    return { text: match[0], tone: tones[group - 1], node: -1 };
  });

/** A line of TypeScript as this app writes it. */
export const paintTypes = colouring(/("(?:[^"\\]|\\.)*"?)|([A-Za-z_$][\w$]*(?=\??:))|\b(string)\b|\b(number)\b|\b(boolean|true|false)\b|\b(null|undefined|unknown)\b|\b(export|interface|type)\b|([A-Za-z_$][\w$]*)|([^"\w$]+|.)/g, ["text", "name", "text", "number", "bool", "null", "note", "name", "mark"]);

/** A line of CSV. A cell with a number in it and nothing else is a number. */
export const paintCsv = colouring(/("(?:[^"]|"")*"?)|((?<![^,;\t|])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?=[,;\t|]|$))|((?<![^,;\t|])(?:true|false)(?=[,;\t|]|$))|([,;\t|]+)|([^,;\t|"]+)/g, ["text", "number", "bool", "mark", "text"]);

// ---- YAML ----

const NUMBER = /^[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?$|^0o[0-7]+$|^0x[\da-fA-F]+$|^[-+]?\.(?:inf|Inf|INF)$|^\.(?:nan|NaN|NAN)$/;
/** What a plain word stands for in YAML 1.2. */
const toneOfWord = (word: string): Tone => (NUMBER.test(word) ? "number" : /^(?:true|True|TRUE|false|False|FALSE)$/.test(word) ? "bool" : /^(?:null|Null|NULL|~)$/.test(word) ? "null" : "text");

const KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#&*!|>%@`{}[\],][^#]*?|[*&!][^\s:]+)(\s*:)(?=\s|$)/;
/** Pieces of a value: quoted, anchors and tags, a comment, brackets, plain words up to the next of these. */
const VALUE = /("(?:[^"\\]|\\.)*"?|'(?:[^']|'')*'?)|((?<!\S)[&*!][^\s,\]}]*)|((?<!\S)#.*)|([{}[\],]+|(?<=[{,]\s*[^,{}:]*):(?=\s))|(\s+)|([^\s{}[\],]+(?:[ \t]+[^\s#{}[\],]+)*|.)/g;
const HEADER = /(?:^|\s)[|>][-+\d]*\s*(?:#.*)?$/;

/** A line of YAML. Lines of a text block are told apart by `insideBlock`. */
export function paintYaml(line: string, block = false): Token[] {
  const out: Token[] = [];
  const add = (text: string, tone: Tone) => {
    if (text) out.push({ text, tone, node: -1 });
  };
  const lead = /^\s*/.exec(line)?.[0] ?? "";
  add(lead, "mark");
  let rest = line.slice(lead.length);
  if (block) {
    add(rest, "text");
    return out;
  }
  if (rest.startsWith("#") || (!lead && rest.startsWith("%"))) {
    add(rest, "note");
    return out;
  }
  if (!lead && /^(?:---|\.\.\.)(?=\s|$)/.test(rest)) {
    add(rest.slice(0, 3), "mark");
    rest = rest.slice(3);
  }
  const dashes = /^(?:[-?](?:\s+|$))+/.exec(rest)?.[0] ?? "";
  add(dashes, "mark");
  rest = rest.slice(dashes.length);
  const key = KEY.exec(rest);
  if (key) {
    add(key[1], "name");
    add(key[2], "mark");
    rest = rest.slice(key[0].length);
  }
  if (HEADER.test(rest) && /^\s*(?:[&!]\S*\s+)*[|>]/.test(rest)) {
    add(rest, "mark");
    return out;
  }
  for (const [text, quoted, tag, comment, mark, space] of rest.matchAll(VALUE)) add(text, quoted ? "text" : tag || comment ? "note" : mark || space ? "mark" : toneOfWord(text));
  return out;
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Whether a line belongs to a text block that a line above has opened with | or >. */
export function insideBlock(lineAt: (number: number) => string, number: number): boolean {
  let own = indentOf(lineAt(number));
  for (let k = number - 1; own > 0 && k >= 1 && k > number - 400; k--) {
    const line = lineAt(k);
    const indent = indentOf(line);
    if (!line.trim() || indent >= own) continue;
    if (HEADER.test(line)) return true;
    own = indent;
  }
  return false;
}

import { locate } from "./scan";
import type { Line, Token, Tone } from "./write";

// Colours for text that may be broken, a few lines at a time. The index knows better, but it ends at the first fault.

const PIECE = /("(?:[^"\\]|\\.)*"?)(\s*:)?|(-?\d[\d.eE+-]*)|\b(true|false)\b|\b(null)\b|([{}[\],:]+)|(\/\/.*|\/\*.*?(?:\*\/|$))|([^"\d{}[\],:/tfn-]+|.)/g;

export function paint(line: string): Token[] {
  const out: Token[] = [];
  const add = (text: string, tone: Tone) => {
    const last = out[out.length - 1];
    if (last?.tone === tone) last.text += text;
    else out.push({ text, tone, node: -1 });
  };
  for (const [whole, text, colon, number, bool, none, mark, note] of line.matchAll(PIECE)) {
    if (text !== undefined) {
      add(text, colon === undefined ? "text" : "name");
      if (colon !== undefined) add(colon, "mark");
    } else if (number !== undefined) add(number, "number");
    else if (bool !== undefined) add(bool, "bool");
    else if (none !== undefined) add(none, "null");
    else if (mark !== undefined) add(mark, "mark");
    else if (note !== undefined) add(note, "note");
    else add(whole, "mark");
  }
  return out;
}

export interface Around {
  lines: Line[];
  /** Number of the first line. */
  first: number;
  /** Which of the lines holds the place, and at which character of it. */
  at: number;
  column: number;
}

/** The lines around a place in the text. Long lines are cut so that the place stays in sight. */
export function linesAround(text: string, offset: number, before = 3, after = 3, clip = 60): Around {
  const place = Math.max(0, Math.min(offset, text.length));
  const { line } = locate(text, place);
  let from = text.lastIndexOf("\n", place - 1) + 1;
  const own = from;
  let first = line;
  for (let k = 0; k < before && from > 0; k++) {
    from = text.lastIndexOf("\n", from - 2) + 1;
    first--;
  }
  const lines: Line[] = [];
  // In a text without line breaks the place itself decides what is shown.
  const shift = Math.max(0, place - own - Math.floor(clip * 0.6));
  let start = from;
  while (lines.length <= line - first + after && start <= text.length) {
    const stop = text.indexOf("\n", start);
    const end = stop < 0 ? text.length : stop;
    const shown = text.slice(start + shift, Math.min(end, start + shift + clip));
    const indent = shift ? 0 : shown.length - shown.trimStart().length;
    lines.push({ indent, tokens: paint(`${shift && shown ? "…" : ""}${shown.slice(indent)}${end > start + shift + clip ? "…" : ""}`) });
    if (stop < 0) break;
    start = stop + 1;
  }
  return { lines, first, at: line - first, column: place - own - shift + (shift ? 1 : 0) };
}

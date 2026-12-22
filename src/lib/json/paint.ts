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

/** Anything that hands out a piece of its text, such as the document of the editor. */
export interface Slices {
  sliceString(from: number, to: number): string;
}

interface Stop {
  at: number;
  inside: boolean;
}

const STRIDE = 65_536;
const counted = new WeakMap<Slices, Map<number, Stop[]>>();

/**
 * Whether a place is inside of quotes, counted from the start of its line.
 * What was counted is kept, so scrolling through a line of several megabytes stays smooth.
 */
export function insideText(text: Slices, line: number, place: number): boolean {
  let lines = counted.get(text);
  if (!lines) counted.set(text, (lines = new Map()));
  let stops = lines.get(line);
  if (!stops) lines.set(line, (stops = [{ at: line, inside: false }]));
  const walk = ({ at, inside }: Stop, to: number): Stop => {
    const piece = text.sliceString(at, to);
    let now = inside;
    let i = 0;
    for (; i < piece.length; i++) {
      const c = piece.charCodeAt(i);
      if (c === 34) now = !now;
      else if (c === 92 && now) i++;
    }
    return { at: at + i, inside: now };
  };
  for (let last = stops[stops.length - 1]; last.at + STRIDE <= place; last = stops[stops.length - 1]) stops.push(walk(last, last.at + STRIDE));
  let k = Math.min(stops.length - 1, Math.floor((place - line) / STRIDE));
  while (stops[k].at > place) k--;
  return walk(stops[k], place).inside;
}

/** Colours for a piece of a line that begins in the middle of a text, or not. */
export function paintFrom(piece: string, inside: boolean): Token[] {
  if (!inside) return paint(piece);
  const [first, ...rest] = paint(`"${piece}`);
  first.text = first.text.slice(1);
  return first.text ? [first, ...rest] : rest;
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

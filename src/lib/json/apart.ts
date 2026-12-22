import type { Token } from "./write";

/** Two lines that begin and end alike. What differs lies from `from` up to `left` in one and up to `right` in the other. */
export interface Part {
  /** Where the text itself begins, behind its name and the first quote. */
  start: number;
  from: number;
  left: number;
  right: number;
}

/** Half a word says nothing, so a word is marked as a whole. */
const inWord = (line: string, at: number) => at >= 0 && /[\p{L}\p{N}\p{M}_]/u.test(line.charAt(at));
const isLow = (line: string, at: number) => line.charCodeAt(at) >= 0xdc00 && line.charCodeAt(at) < 0xe000;

/** An odd number of backslashes before a place: it is in the middle of an escape. */
function inEscape(line: string, at: number): boolean {
  let slashes = 0;
  while (line[at - 1 - slashes] === "\\") slashes++;
  return slashes % 2 === 1;
}

/** The part of two texts that is not the same, by whole words. Null when they share no word, because then everything is another text. */
export function apart(left: string, right: string, start = 0): Part | null {
  const most = Math.min(left.length, right.length);
  let from = start;
  while (from < most && left[from] === right[from]) from++;
  let back = 0;
  while (back < most - from && left[left.length - 1 - back] === right[right.length - 1 - back]) back++;
  let a = left.length - back;
  let b = right.length - back;
  while (from > start && inWord(left, from - 1) && (inWord(left, from) || inWord(right, from))) from--;
  while (from > start && (isLow(left, from) || isLow(right, from) || inEscape(left, from))) from--;
  while (inWord(left, a) && (inWord(left, a - 1) || inWord(right, b - 1))) {
    a++;
    b++;
  }
  while (a < left.length && (isLow(left, a) || inEscape(left, a) || inEscape(right, b))) {
    a++;
    b++;
  }
  if ((from === a && from === b) || !/[\p{L}\p{N}]/u.test(left.slice(start, from) + left.slice(a))) return null;
  return { start, from, left: a, right: b };
}

/**
 * A line with room for so many letters. When what differs would lie outside, the text before it gives way to an
 * ellipsis, by the same words on both sides.
 */
export function intoSight(line: string, part: Part, side: "left" | "right", room: number): { line: string; from: number; to: number } {
  const { start, from } = part;
  const to = part[side];
  const longest = Math.min(Math.max(part.left, part.right) - from, Math.floor(room / 2));
  if (from + longest + 1 <= room) return { line, from, to };
  // A few words before it stay, for finding the place again.
  let at = Math.max(start, from - Math.floor(room / 4));
  const space = line.indexOf(" ", at);
  if (space >= 0 && space < from) at = space + 1;
  const gone = at - start - 1;
  return gone < 4 ? { line, from, to } : { line: `${line.slice(0, start)}…${line.slice(at)}`, from: from - gone, to: to - gone };
}

/** Coloured pieces, cut into what lies before a stretch of the line, in it, and behind it. */
export function cutTokens(tokens: readonly Token[], from: number, to: number): [before: Token[], inside: Token[], after: Token[]] {
  const out: [Token[], Token[], Token[]] = [[], [], []];
  let at = 0;
  for (const token of tokens) {
    const end = at + token.text.length;
    const cuts = [at, Math.min(end, Math.max(at, from)), Math.min(end, Math.max(at, to)), end];
    out.forEach((list, k) => {
      if (cuts[k + 1] > cuts[k]) list.push({ ...token, text: token.text.slice(cuts[k] - at, cuts[k + 1] - at) });
    });
    at = end;
  }
  return out;
}

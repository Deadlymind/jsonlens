import { insideText } from "./paint";

/** A stretch of a text that is too long for the editor. */
export interface Part {
  from: number;
  to: number;
  /** Number of its first line in the whole text. */
  line: number;
}

const linesBefore = (text: string, end: number): number => {
  let lines = 0;
  for (let at = text.indexOf("\n"); at >= 0 && at < end; at = text.indexOf("\n", at + 1)) lines++;
  return lines;
};

const isSplitPair = (text: string, at: number) => at > 0 && at < text.length && (text.charCodeAt(at) & 0xfc00) === 0xdc00;

/** About `size` characters with a place in the middle of them. They begin and end with a line, unless the lines are too long for that. */
export function partAround(text: string, place: number, size: number): Part {
  if (text.length <= size) return { from: 0, to: text.length, line: 1 };
  const wish = Math.max(0, Math.min(place - (size >> 1), text.length - size));
  let from = wish;
  if (wish > 0) {
    const next = text.indexOf("\n", wish - 1) + 1;
    if (next > 0 && next <= Math.max(place, wish + 1) && next - wish < size / 2) from = next;
    else {
      // One endless line: begin outside of quotes, so that the colours are right.
      const whole = { sliceString: (a: number, b: number) => text.slice(a, b) };
      if (insideText(whole, text.lastIndexOf("\n", wish - 1) + 1, wish)) {
        const most = Math.min(place, wish + (size >> 2));
        for (from = wish; from < most && text.charCodeAt(from) !== 34; from++) if (text.charCodeAt(from) === 92) from++;
        from = Math.min(from + 1, place);
      }
      if (isSplitPair(text, from)) from++;
    }
  }
  let to = Math.min(text.length, from + size);
  if (to < text.length) {
    const last = text.lastIndexOf("\n", to);
    if (last > place && to - last < size / 2) to = last;
    else if (isSplitPair(text, to)) to++;
  }
  return { from, to, line: linesBefore(text, from) + 1 };
}

/** The stretch before or after another one. They overlap a little, so that nobody loses the thread. */
export function partBeside(text: string, part: Part, way: -1 | 1, size: number): Part {
  const overlap = Math.floor(size / 20);
  return partAround(text, way < 0 ? part.from + overlap - (size >> 1) : part.to - overlap + (size >> 1), size);
}

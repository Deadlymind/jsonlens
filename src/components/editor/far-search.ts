import { SearchQuery } from "@codemirror/search";
import { EditorState } from "@codemirror/state";

// The search of the editor sees what the editor holds. A very long document is there only in part, so for that one the
// same search goes over the whole text, a stretch at a time.

export interface Hit {
  from: number;
  to: number;
  /** What a regular expression found, for $1 in the replacement. */
  match?: RegExpExecArray;
}

/** How much is looked at in one go, and how much of the text around it the search may see. */
const STRETCH = 500_000;
const SPARE = 5_000;

const PLAIN = /^[\0-\x7f]*$/;
const unquoted = (words: string, literal: boolean) => (literal ? words : words.replace(/\\([nrt\\])/g, (_, sign: string) => (sign === "n" ? "\n" : sign === "r" ? "\r" : sign === "t" ? "\t" : "\\")));

/** The same question as a regular expression, which is answered fifteen times as fast. Only right for plain letters. */
function quick({ search, literal, caseSensitive, wholeWord }: SearchQuery): SearchQuery | null {
  const words = unquoted(search, literal);
  return PLAIN.test(words) ? new SearchQuery({ search: words.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), regexp: true, caseSensitive, wholeWord }) : null;
}

/**
 * Everything that begins between two places, in reading order and without overlaps. After every stretch there is a
 * null, for whoever wants to take a breath.
 */
export function* hitsIn(text: string, query: SearchQuery, from = 0, to = text.length, stretch = STRETCH, least = SPARE): Generator<Hit | null> {
  const fast = query.regexp ? null : quick(query);
  let spare = Math.max(least, 2 * query.search.length);
  for (let at = from; at < to; ) {
    const start = Math.max(0, at - spare);
    const end = Math.min(to, at + stretch);
    const stop = Math.min(text.length, end + spare);
    const seen = text.slice(start, stop);
    const cursor = (fast && PLAIN.test(seen) ? fast : query).getCursor(EditorState.create({ doc: seen }), at - start);
    let next = end;
    for (let found = cursor.next(); !found.done; found = cursor.next()) {
      const hit = { ...found.value, from: found.value.from + start, to: found.value.to + start } as Hit;
      if (hit.from >= end) break;
      if (hit.to === stop && stop < text.length) {
        // It may go on behind what can be seen from here: look again from there, and further.
        next = hit.from;
        spare *= 8;
        break;
      }
      yield hit;
      next = Math.max(end, hit.to);
    }
    at = next;
    yield null;
  }
}

const pause = () => new Promise((done) => setTimeout(done));

/** Go through a search without holding up the page. `still` says whether anybody is waiting for it. */
async function collect(hits: Generator<Hit | null>, still: () => boolean, most = Infinity): Promise<Hit[]> {
  const out: Hit[] = [];
  let last = performance.now();
  for (const hit of hits) {
    if (hit) {
      out.push(hit);
      if (out.length >= most) break;
    } else if (performance.now() - last > 40) {
      await pause();
      if (!still()) return [];
      last = performance.now();
    }
  }
  return out;
}

export const allHits = (text: string, query: SearchQuery, still = () => true): Promise<Hit[]> => collect(hitsIn(text, query), still);

/** The first one behind a place. After the last one it goes on from the beginning. */
export async function hitAfter(text: string, query: SearchQuery, place: number, still = () => true): Promise<Hit | null> {
  const [hit] = await collect(hitsIn(text, query, place), still, 1);
  return hit ?? (await collect(hitsIn(text, query, 0, place), still, 1))[0] ?? null;
}

/** The last one that ends before a place, or else the last of all. */
export async function hitBefore(text: string, query: SearchQuery, place: number, still = () => true): Promise<Hit | null> {
  const last = async (from: number, to: number): Promise<Hit | null> => {
    for (let end = to; end > from; end -= STRETCH) {
      const found = (await collect(hitsIn(text, query, Math.max(from, end - STRETCH), end), still)).findLast((hit) => hit.to <= to);
      if (found) return found;
    }
    return null;
  };
  return (await last(0, place)) ?? (await last(place, text.length));
}

/** What stands there afterwards: \n is a line break, and after a regular expression $1 and $& are what it found. */
export function replacementOf({ replace, literal, regexp }: SearchQuery, { match }: Hit): string {
  const words = unquoted(replace, literal);
  if (!regexp || !match) return words;
  return words.replace(/\$([$&]|\d+)/g, (whole, sign: string) => {
    if (sign === "&") return match[0];
    if (sign === "$") return "$";
    for (let length = sign.length; length > 0; length--) {
      const group = Number(sign.slice(0, length));
      if (group > 0 && group < match.length) return (match[group] ?? "") + sign.slice(length);
    }
    return whole;
  });
}

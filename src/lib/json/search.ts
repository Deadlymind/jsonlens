import { NUMBER, TEXT, nameEnd, nameOf, nodeAtOffset, textOf, type DocIndex } from "./scan";

export interface Found {
  /** The values, in reading order. Each one once, even when a word occurs twice in it. */
  nodes: Int32Array;
  /** The exact number, also when `nodes` was cut off. */
  total: number;
}

export const MAX_FOUND = 50_000;

const escapeForRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

/**
 * Find words in names and single values, whatever their case. Searches the text itself in one go;
 * only the few names and values with escapes are unwrapped and looked at one by one.
 */
export function search(doc: DocIndex, words: string): Found {
  if (words === "" || !doc.length) return { nodes: new Int32Array(0), total: 0 };
  const hits: number[] = [];
  let total = 0;
  const pattern = new RegExp(escapeForRegExp(words), "gi");
  let last = -1;
  for (let match = pattern.exec(doc.text); match; match = pattern.exec(doc.text)) {
    const at = match.index;
    const to = at + match[0].length;
    const node = nodeAtOffset(doc, at);
    if (node < 0) break;
    const name = doc.name[node];
    const start = doc.start[node];
    // Names and texts count without their quotes. Brackets, commas and spacing never match.
    let inside = false;
    let stop = to;
    if (name >= 0 && at < start) {
      const end = nameEnd(doc, node);
      inside = at > name && to < end && !(doc.escaped[node] & 2);
      stop = end;
    } else if (doc.kind[node] === TEXT) {
      inside = at > start && to < doc.end[node] && !(doc.escaped[node] & 1);
      stop = doc.end[node];
    } else if (doc.kind[node] >= NUMBER) {
      inside = at >= start && to <= doc.end[node];
      stop = doc.end[node];
    }
    if (!inside) {
      pattern.lastIndex = at + 1;
      continue;
    }
    if (node !== last) {
      last = node;
      total++;
      if (hits.length < MAX_FOUND) hits.push(node);
    }
    // One hit per name and per value is enough.
    pattern.lastIndex = Math.max(stop - 1, at + 1);
  }

  const wanted = words.toLowerCase();
  const extra: number[] = [];
  const known = new Set(hits);
  for (let node = 0; node < doc.length; node++) {
    const flags = doc.escaped[node];
    if (!flags || known.has(node)) continue;
    const inName = flags & 2 && (nameOf(doc, node) as string).toLowerCase().includes(wanted);
    if (inName || (flags & 1 && textOf(doc, node).toLowerCase().includes(wanted))) {
      total++;
      if (extra.length < MAX_FOUND) extra.push(node);
    }
  }
  const all = extra.length ? hits.concat(extra).sort((a, b) => a - b) : hits;
  return { nodes: Int32Array.from(all.slice(0, MAX_FOUND)), total };
}

/** The first found value at or after a value, going round at the end. For "next" from where the reader is. */
export function nextFound(nodes: Int32Array, from: number): number {
  let low = 0;
  let high = nodes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (nodes[middle] < from) low = middle + 1;
    else high = middle;
  }
  return nodes.length ? low % nodes.length : -1;
}

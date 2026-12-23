import { ARRAY, NULL, NUMBER, OBJECT, TEXT, nameOf, textOf, type DocIndex } from "./scan";
import type { Block } from "./treemap";

// What is written into the blocks of the map. A word is shown whole or not at all: the colour says what a block is,
// and the lens reads the rest.

/** The member that people would call the object by. */
const TITLES = ["name", "title", "label", "id", "key", "code", "slug", "sku", "event", "type"];

export function titleOf(doc: DocIndex, node: number): string | null {
  if (doc.kind[node] !== OBJECT) return null;
  let best = TITLES.length;
  let found = -1;
  const stop = node + doc.size[node];
  let looked = 0;
  for (let child = node + 1; child < stop && looked < 24; child += doc.size[child], looked++) {
    const kind = doc.kind[child];
    if ((kind !== TEXT && kind !== NUMBER) || doc.end[child] - doc.start[child] > 80) continue;
    const rank = TITLES.indexOf((nameOf(doc, child) as string).toLowerCase());
    if (rank >= 0 && rank < best) {
      best = rank;
      found = child;
    }
  }
  if (found < 0) return null;
  return doc.kind[found] === TEXT ? textOf(doc, found) : doc.text.slice(doc.start[found], doc.end[found]);
}

/** Longer pictures would cost more to copy around than they are worth in a map. */
const MOST_PICTURE = 600_000;

/** The address of the picture that a text holds (data:image/png;base64,…), or null. */
export function pictureOf(doc: DocIndex, node: number): string | null {
  if (doc.kind[node] !== TEXT || doc.end[node] - doc.start[node] > MOST_PICTURE) return null;
  const from = doc.start[node] + 1;
  if (!doc.text.startsWith("data:image/", from) || !/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]./.test(doc.text.slice(from, from + 60))) return null;
  return textOf(doc, node);
}

/** Width of a letter (Martian Mono, condensed, 11.5 pixels), height of a line, and the margin at both sides together. */
export const LETTER = 6.9;
export const LINE = 14;
const MARGIN = 7;
/** The air above the first line. With less room than a line and this, letters like g would hang over the lower edge. */
export const ABOVE = 2;
/** A text that is cut off needs at least this much room, or it says nothing. */
const LEAST_LETTERS = 11;
const LEAST_LINES = 3;

/** A text in lines of at most so many letters, broken at spaces. Null when that would tear words or leave next to nothing. */
export function breakLines(text: string, letters: number, most: number): string | null {
  if (letters < 1 || most < 1) return null;
  const roomy = letters >= LEAST_LETTERS && most >= LEAST_LINES;
  const lines: string[] = [];
  let line = "";
  const cut = () => {
    if (!roomy) return null;
    const last = lines[most - 1];
    lines.length = most;
    lines[most - 1] = `${last.slice(0, letters - 1).trimEnd()}…`;
    return lines.join("\n");
  };
  for (const word of text.replace(/\s+/g, " ").trim().split(" ")) {
    if (line && line.length + 1 + word.length <= letters) {
      line += ` ${word}`;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    // Codes without spaces fill the block like a wall of bricks; words are not torn apart.
    while (line.length > letters) {
      if (!roomy || line.length < 24) return null;
      lines.push(line.slice(0, letters));
      line = line.slice(letters);
      if (lines.length > most) return cut();
    }
    if (lines.length >= most) return cut();
  }
  lines.push(line);
  return lines.length > most ? cut() : lines.join("\n");
}

/** The beginning of a text, without unescaping megabytes of it. */
function beginning(doc: DocIndex, node: number, room: number): string {
  const from = doc.start[node] + 1;
  if (doc.end[node] - from <= room + 1) return textOf(doc, node);
  // Escapes in a part that is cut anywhere: line breaks count as spaces, the rest stays as written.
  return doc.text.slice(from, from + room).replace(/\\[nrt]/g, " ").replace(/\\+$/, "");
}

/** In a list of short values either (nearly) all of them are written out or none: a few scattered ones look like a mistake. */
function calmLists(doc: DocIndex, blocks: Block[]): void {
  const lists = new Map<number, Block[]>();
  for (const block of blocks) {
    const list = doc.parent[block.node];
    if (block.kind <= ARRAY || block.kind > NULL || list < 0 || doc.kind[list] !== ARRAY || doc.end[block.node] - doc.start[block.node] > 14) continue;
    const others = lists.get(block.up);
    if (others) others.push(block);
    else lists.set(block.up, [block]);
  }
  for (const items of lists.values()) {
    if (items.length < 4 || items.filter(({ text }) => text).length >= items.length * 0.8) continue;
    for (const item of items) item.text = "";
  }
}

/** Write names and values into the blocks that have room for them. `sx` and `sy` tell how far the sheet is stretched. */
export function nameBlocks(doc: DocIndex, blocks: Block[], sx = 1, sy = 1): void {
  for (const block of blocks) {
    const group = block.kind > NULL;
    block.name = block.text = "";
    block.picture = null;
    const w = block.w * sx;
    const h = block.h * sy;
    if (w < LETTER + MARGIN || h < LINE + ABOVE) continue;
    // Without a strip for the name the first block inside begins right here, and has something to say itself.
    if (block.open && block.head * sy < LINE + ABOVE) continue;
    const letters = Math.floor((w - MARGIN) / LETTER);
    const name = group ? `${block.from}–${block.to - 1}` : (nameOf(doc, block.node) ?? (block.kind <= ARRAY ? (titleOf(doc, block.node) ?? (doc.parent[block.node] < 0 ? "" : String(doc.order[block.node]))) : ""));
    if (block.kind <= ARRAY || group) {
      const cut = group ? `${block.from}…` : letters >= 5 ? `${name.slice(0, letters - 1)}…` : "";
      block.name = name.length <= letters ? name : cut.length <= letters ? cut : "";
      continue;
    }
    if (name.length <= letters) block.name = name;
    if (block.kind === TEXT && w >= 48 && h >= 48) block.picture = pictureOf(doc, block.node);
    const lines = Math.floor((h - ABOVE) / LINE) - (block.name ? 1 : 0);
    if (lines < 1) continue;
    if (block.kind === TEXT) block.text = breakLines(beginning(doc, block.node, letters * lines + 8), letters, lines) ?? "";
    else if (doc.end[block.node] - doc.start[block.node] <= letters) block.text = doc.text.slice(doc.start[block.node], doc.end[block.node]);
  }
  calmLists(doc, blocks);
}

import { ARRAY, NULL, NUMBER, TEXT } from "../../lib/json/scan";
import type { Block } from "../../lib/json/treemap";

/** The four colours of the map, in the order in which a mixed block shows its shares. */
export const TONES = ["text", "number", "bool", "none"] as const;
export type BlockTone = (typeof TONES)[number];

export const blockTone = (kind: number): BlockTone => (kind === TEXT ? "text" : kind === NUMBER ? "number" : kind === NULL ? "none" : "bool");

export interface Slice {
  tone: BlockTone;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A container that is too small to be opened still shows what is in it: a slice for each kind of value. */
export function slicesOf(block: Pick<Block, "x" | "y" | "w" | "h" | "mix">): Slice[] {
  const { x, y, w, h, mix } = block;
  const out: Slice[] = [];
  let at = 0;
  mix?.forEach((share, k) => {
    if (share <= 0) return;
    out.push(w >= h ? { tone: TONES[k], x: x + at * w, y, w: share * w, h } : { tone: TONES[k], x, y: y + at * h, w, h: share * h });
    at += share;
  });
  return out;
}

/** An empty list or object has nothing in it to show. */
export const isBare = (block: Block) => block.open || (block.kind <= ARRAY && block.count === 0);

export interface Layer {
  name: string;
  d: string;
}

/** All blocks of one colour as one path: a map of 500 blocks then needs a dozen elements and not 500. */
export function layersOf(blocks: readonly Block[]): Layer[] {
  const layers = new Map<string, string[]>();
  const add = (name: string, x: number, y: number, w: number, h: number) => {
    // Whole pixels, with one left free between neighbours.
    const left = Math.round(x);
    const top = Math.round(y);
    const width = Math.max(1, Math.round(x + w) - left - 1);
    const height = Math.max(1, Math.round(y + h) - top - 1);
    const list = layers.get(name);
    const piece = `M${left} ${top}h${width}v${height}h${-width}z`;
    if (list) list.push(piece);
    else layers.set(name, [piece]);
  };
  for (const block of blocks) {
    const { x, y, w, h, level } = block;
    if (isBare(block)) add(`deep-${Math.min(4, level + 1)}`, x, y, w, h);
    else if (block.mix) for (const slice of slicesOf(block)) add(`b-${slice.tone} s-${Math.min(3, level)}`, slice.x, slice.y, slice.w, slice.h);
    else add(`b-${blockTone(block.kind)} s-${Math.min(3, level)}`, x, y, w, h);
  }
  // Containers first, the outer ones at the very bottom.
  return [...layers]
    .map(([name, pieces]) => ({ name, d: pieces.join("") }))
    .sort((a, b) => Number(b.name.startsWith("deep")) - Number(a.name.startsWith("deep")) || a.name.localeCompare(b.name));
}

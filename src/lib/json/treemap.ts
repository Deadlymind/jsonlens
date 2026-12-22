import { ARRAY, NULL, NUMBER, OBJECT, TEXT, entryStart, nameOf, textOf, type DocIndex } from "./scan";

/** A run of neighbours that are too small to draw one by one. */
export const GROUP = 7;

/** A branch of the document, or the children `from` up to (not including) `to` of a long one. */
export interface Place {
  node: number;
  from: number;
  to: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Block extends Rect {
  node: number;
  /** Where the value (for a group: its first item) starts in the text. */
  start: number;
  /** The kind of the value, or GROUP. */
  kind: number;
  /** For a group: the positions it covers. */
  from: number;
  to: number;
  /** Direct children, for a container or group. */
  count: number;
  bytes: number;
  /** Height of the strip with the name, 0 when there is none. */
  head: number;
  level: number;
  /** The block around this one, or -1. */
  up: number;
  /** Others are drawn inside this block. */
  open: boolean;
  name: string;
  text: string;
  /** The address of a picture that is written into the document, when there is room to show it. */
  picture: string | null;
  /** What a container that is not opened consists of: shares of text, numbers, true/false and null. */
  mix: [number, number, number, number] | null;
}

export interface MapLayout {
  width: number;
  height: number;
  place: Place;
  /** Bytes of the place. */
  bytes: number;
  /** Square pixels per byte. */
  scale: number;
  blocks: Block[];
}

export interface MapOptions {
  /** Height of the name strip of a container. */
  head?: number;
  /** Frame inside a container. */
  pad?: number;
  /** Items are grouped when one would get fewer square pixels than this. */
  smallest?: number;
  /** Where to draw, when that is not the whole sheet. With two areas the largest values are shared out between them. */
  areas?: Rect[];
}

interface Item {
  node: number;
  from: number;
  to: number;
  count: number;
  bytes: number;
  /** First value of the run, for groups. */
  first: number;
  /** One past the last value of the run. */
  last: number;
  group: boolean;
}

const keyOf = (item: { node: number; from: number; to: number }, group: boolean) => (group ? `${item.node}:${item.from}:${item.to}` : item.node);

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

/** The children of a place, or runs of ten, a hundred, a thousand of them when there is too little room for each. */
function itemsOf(doc: DocIndex, place: Place, area: number, smallest: number): Item[] {
  const { node, from, to } = place;
  const count = to - from;
  const stop = node + doc.size[node];
  let step = 1;
  // The fewest groups that are at least two: the map then opens level by level, like the regions of an atlas.
  if (area / count < smallest) while (step * 10 < count) step *= 10;
  const items: Item[] = [];
  let child = node + 1;
  for (let at = 0; child < stop && at < to; at++) {
    const after = child + doc.size[child];
    if (at >= from) {
      if (step === 1) items.push({ node: child, from: 0, to: doc.count[child], count: doc.count[child], bytes: doc.bytes[child], first: child, last: after, group: false });
      else {
        const start = at - (at % step);
        const open = items[items.length - 1];
        if (open && open.from <= at && at < open.to) {
          open.bytes += doc.bytes[child] + 1;
          open.last = after;
          open.count++;
        } else items.push({ node, from: Math.max(start, from), to: Math.min(start + step, to), count: 1, bytes: doc.bytes[child], first: child, last: after, group: true });
      }
    }
    child = after;
  }
  return items;
}

/** The squarified treemap of Bruls, Huizing and van Wijk: rows are filled for as long as their blocks get squarer. */
export function squarify(weights: readonly number[], area: Rect): Rect[] {
  const out: Rect[] = new Array<Rect>(weights.length);
  let total = 0;
  for (const weight of weights) total += weight;
  let { x, y, w, h } = area;
  const factor = total > 0 ? (w * h) / total : 0;
  let at = 0;
  while (at < weights.length) {
    const short = Math.min(w, h);
    let sum = 0;
    let least = Infinity;
    let most = 0;
    let worst = Infinity;
    let end = at;
    while (end < weights.length) {
      const size = weights[end] * factor;
      const nextSum = sum + size;
      const nextLeast = Math.min(least, size);
      const nextMost = Math.max(most, size);
      const square = short * short;
      const next = Math.max((square * nextMost) / (nextSum * nextSum), (nextSum * nextSum) / (square * nextLeast));
      if (end > at && next > worst) break;
      sum = nextSum;
      least = nextLeast;
      most = nextMost;
      worst = next;
      end++;
    }
    // The last row takes what is left, so rounding never leaves a gap.
    const thick = short > 0 ? (end === weights.length ? (w >= h ? w : h) : sum / short) : 0;
    let along = 0;
    for (let k = at; k < end; k++) {
      const length = sum > 0 ? ((weights[k] * factor) / sum) * short : 0;
      out[k] = w >= h ? { x, y: y + along, w: thick, h: length } : { x: x + along, y, w: length, h: thick };
      along += length;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
    at = end;
  }
  return out;
}

/** Share values out between two areas so that both get the same scale: tries every combination of the largest twelve. */
function shareOut(weights: number[], first: number, second: number): boolean[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const wanted = (total * second) / (first + second);
  const order = weights.map((_, k) => k).sort((a, b) => weights[b] - weights[a]);
  const tried = order.slice(0, 12);
  let best = 0;
  let gap = Infinity;
  for (let mask = 0; mask < 1 << tried.length; mask++) {
    let sum = 0;
    for (let k = 0; k < tried.length; k++) if (mask & (1 << k)) sum += weights[tried[k]];
    if (Math.abs(sum - wanted) < gap) {
      gap = Math.abs(sum - wanted);
      best = mask;
    }
  }
  const inSecond = weights.map(() => false);
  tried.forEach((k, bit) => (inSecond[k] = (best & (1 << bit)) !== 0));
  return inSecond;
}

const LETTERS = 6.2;

/**
 * Draw a place to scale: the area of a block is its share of the bytes.
 *
 * Name strips and frames take room as well, so a plain nested treemap squeezes whatever lies deep.
 * This one is laid out three times: each time the room that strips and frames took is added to what a
 * container asks for, until the blocks that carry the values have the same number of pixels per byte.
 */
export function layoutMap(doc: DocIndex, place: Place, width: number, height: number, options: MapOptions = {}): MapLayout {
  const { head = 18, pad = 2, smallest = 150 } = options;
  const areas = options.areas ?? [{ x: 0, y: 0, w: width, h: height }];
  const room = areas.reduce((sum, area) => sum + area.w * area.h, 0);
  const kind = doc.length ? doc.kind[place.node] : NULL;
  const empty: MapLayout = { width, height, place, bytes: doc.length ? doc.bytes[place.node] : 0, scale: 0, blocks: [] };
  if (!doc.length || room < 1) return empty;

  let asks = new Map<number | string, number>();
  let scale = 0;
  let blocks: Block[] = [];
  let second: boolean[] | null = null;

  const passes = 3;
  for (let pass = 0; pass < passes; pass++) {
    const final = pass === passes - 1;
    blocks = [];
    const weigh = (item: Item) => asks.get(keyOf(item, item.group)) ?? item.bytes * (scale || 1);

    const draw = (items: Item[], area: Rect, level: number, up: number, ordered: boolean) => {
      let list = items;
      let weights = list.map(weigh);
      if (weights.length > 1) {
        let least = Infinity;
        let most = 0;
        for (const weight of weights) {
          if (weight < least) least = weight;
          if (weight > most) most = weight;
        }
        // Lists keep their order as long as their items are alike.
        if (!ordered || most > least * 6) {
          const order = weights.map((_, k) => k).sort((a, b) => weights[b] - weights[a]);
          list = order.map((k) => items[k]);
          weights = order.map((k) => weights[k]);
        }
      }
      const rects = squarify(weights, area);
      list.forEach((item, k) => add(item, rects[k], level, up));
    };

    const add = (item: Item, rect: Rect, level: number, up: number) => {
      const type = item.group ? GROUP : doc.kind[item.node];
      const holds = type <= ARRAY || type === GROUP;
      const { w, h } = rect;
      const roomy = holds && item.count > 0 && w >= 22 && h >= 22;
      const strip = roomy && w >= 40 && h >= head + 20 ? head : 0;
      const inner: Rect = { x: rect.x + pad, y: rect.y + (strip || pad), w: w - 2 * pad, h: h - (strip || pad) - pad };
      let kids: Item[] = [];
      if (roomy) {
        kids = itemsOf(doc, item.group ? item : { node: item.node, from: 0, to: item.count }, inner.w * inner.h, smallest);
        // Not worth opening when even the groups would be specks.
        if ((inner.w * inner.h) / kids.length < smallest * 0.6) kids = [];
      }
      const at = blocks.length;
      blocks.push({
        ...rect,
        node: item.node,
        start: entryStart(doc, item.first),
        kind: type,
        from: item.group ? item.from : 0,
        to: item.group ? item.to : 0,
        count: item.count,
        bytes: item.bytes,
        head: kids.length ? strip : 0,
        level,
        up,
        open: kids.length > 0,
        name: "",
        text: "",
        picture: null,
        mix: null,
      });
      if (kids.length) draw(kids, inner, level + 1, at, type !== OBJECT);
      else if (final && holds) blocks[at].mix = mixOf(doc, item.first, item.last);
    };

    if (kind > ARRAY || doc.count[place.node] === 0) {
      add({ node: place.node, from: 0, to: 0, count: 0, bytes: doc.bytes[place.node], first: place.node, last: place.node + 1, group: false }, areas[0], 0, -1);
      scale = room / Math.max(1, doc.bytes[place.node]);
    } else {
      const items = itemsOf(doc, place, room, smallest);
      if (areas.length === 2 && items.length > 1) {
        const weights = items.map(weigh);
        second ??= shareOut(weights, areas[0].w * areas[0].h, areas[1].w * areas[1].h);
        const split = second.length === items.length ? second : shareOut(weights, areas[0].w * areas[0].h, areas[1].w * areas[1].h);
        for (const side of [false, true]) {
          const part = items.filter((_, k) => split[k] === side);
          if (part.length) draw(part, areas[side ? 1 : 0], 0, -1, kind === ARRAY);
        }
      } else draw(items, areas[0], 0, -1, kind === ARRAY);

      // What did strips and frames take, and what must every container ask for next time?
      let taken = 0;
      let shown = 0;
      const own = blocks.map((block) => {
        if (!block.open) {
          shown += block.bytes;
          return 0;
        }
        const inner = (block.w - 2 * pad) * (block.h - (block.head || pad) - pad);
        const frame = block.w * block.h - inner;
        taken += frame;
        return frame;
      });
      if (taken < room * 0.7) {
        scale = (room - taken) / Math.max(1, shown);
        asks = new Map();
        const needs = blocks.map((block, k) => (block.open ? own[k] : block.bytes * scale));
        for (let k = blocks.length - 1; k >= 0; k--) {
          const { up } = blocks[k];
          if (up >= 0) needs[up] += needs[k];
          asks.set(keyOf(blocks[k], blocks[k].kind === GROUP), needs[k]);
        }
      }
    }
  }

  nameBlocks(doc, blocks);
  const bytes = place.from === 0 && place.to >= doc.count[place.node] ? doc.bytes[place.node] : blocks.reduce((sum, block) => sum + (block.up < 0 ? block.bytes : 0), 0);
  return { width, height, place, bytes, scale, blocks };
}

/** Write words into the blocks, but only where they can be read. `sx` and `sy` tell how far the sheet is stretched. */
export function nameBlocks(doc: DocIndex, blocks: Block[], sx = 1, sy = 1): void {
  for (const block of blocks) {
    block.name = block.text = "";
    block.picture = null;
    const w = block.w * sx;
    const h = block.h * sy;
    if (w < 12 || h < 11) continue;
    const letters = Math.floor((w - 4) / LETTERS);
    const small = w < 26;
    if (block.kind === GROUP) {
      if (!small) block.name = `${block.from}–${block.to - 1}`;
      continue;
    }
    const name = nameOf(doc, block.node);
    const title = name === null ? titleOf(doc, block.node) : null;
    // A narrow block has room for its value or for nothing.
    if (!small) block.name = (name ?? title ?? (block.kind > ARRAY || doc.parent[block.node] < 0 ? "" : String(doc.order[block.node]))).slice(0, 80);
    if (block.kind <= ARRAY) continue;
    if (block.kind === TEXT && w >= 48 && h >= 48) block.picture = pictureOf(doc, block.node);
    const lines = Math.max(1, Math.floor((h - (block.name ? 17 : 4)) / 14));
    if (block.name && h < 30) continue;
    const length = doc.end[block.node] - doc.start[block.node];
    if (small && length > letters) continue;
    block.text = clipped(doc, block.node, Math.min(2400, letters * lines));
  }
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

function clipped(doc: DocIndex, node: number, room: number): string {
  const from = doc.start[node];
  const to = doc.end[node];
  if (doc.kind[node] !== TEXT) return doc.text.slice(from, Math.min(to, from + room));
  if (to - from - 2 <= room) return textOf(doc, node);
  const part = doc.text.slice(from + 1, from + 1 + room);
  // Escapes in a part that is cut anywhere: show line breaks as spaces and leave the rest as written.
  return `${part.replace(/\\[nrt]/g, " ").replace(/\\+$/, "")}…`;
}

/** What the values from `first` up to `last` consist of, as shares of their bytes. */
export function mixOf(doc: DocIndex, first: number, last: number): [number, number, number, number] {
  let text = 0;
  let number = 0;
  let bool = 0;
  let none = 0;
  for (let node = first; node < last; node++) {
    const kind = doc.kind[node];
    if (kind === TEXT) text += doc.bytes[node];
    else if (kind === NUMBER) number += doc.bytes[node];
    else if (kind === NULL) none += doc.bytes[node];
    else if (kind > NUMBER) bool += doc.bytes[node];
  }
  const all = text + number + bool + none;
  return all ? [text / all, number / all, bool / all, none / all] : [0, 0, 0, 1];
}

export const wholePlace = (doc: DocIndex, node = 0): Place => ({ node, from: 0, to: doc.length ? doc.count[node] : 0 });

/** The block that shows a value: its own, or the closest one it is hidden in. -1 when it is outside the place. */
export function blockOf(doc: DocIndex, blocks: readonly Block[], node: number): number {
  if (node < 0 || node >= doc.length) return -1;
  const byNode = new Map<number, number>();
  const groups = new Map<number, number[]>();
  blocks.forEach((block, k) => {
    if (block.kind === GROUP) {
      const list = groups.get(block.node);
      if (list) list.push(k);
      else groups.set(block.node, [k]);
    } else byNode.set(block.node, k);
  });
  let below = -1;
  for (let at = node; at >= 0; below = at, at = doc.parent[at]) {
    const own = byNode.get(at);
    const runs = below >= 0 ? groups.get(at) : undefined;
    if (runs) {
      const order = doc.order[below];
      // The innermost group that covers the child.
      let best = -1;
      for (const k of runs) if (blocks[k].from <= order && order < blocks[k].to && (best < 0 || blocks[k].level > blocks[best].level)) best = k;
      if (best >= 0) return best;
    }
    if (own !== undefined) return own;
  }
  return -1;
}

/** The innermost block at a point, or -1. Blocks come before what is inside them. */
export function blockAt(blocks: readonly Block[], x: number, y: number): number {
  for (let k = blocks.length - 1; k >= 0; k--) {
    const block = blocks[k];
    if (x >= block.x && x < block.x + block.w && y >= block.y && y < block.y + block.h) return k;
  }
  return -1;
}

/** The nearest block in a direction, for the arrow keys. Moves between blocks that carry something, not between frames. */
export function blockToward(blocks: readonly Block[], from: number, way: "left" | "right" | "up" | "down"): number {
  const here = blocks[from];
  if (!here) return blocks.findIndex((block) => !block.open);
  const cx = here.x + here.w / 2;
  const cy = here.y + here.h / 2;
  let best = -1;
  let least = Infinity;
  blocks.forEach((block, k) => {
    if (k === from || block.open) return;
    const sideways = way === "left" || way === "right";
    // The near edge must lie beyond the edge we leave through.
    const ahead = way === "left" ? here.x - (block.x + block.w) : way === "right" ? block.x - (here.x + here.w) : way === "up" ? here.y - (block.y + block.h) : block.y - (here.y + here.h);
    if (ahead < -1) return;
    const low = sideways ? block.y : block.x;
    const high = sideways ? block.y + block.h : block.x + block.w;
    const line = sideways ? cy : cx;
    const aside = line < low ? low - line : line > high ? line - high : 0;
    const distance = Math.max(0, ahead) + aside * 3;
    if (distance < least) {
      least = distance;
      best = k;
    }
  });
  return best;
}


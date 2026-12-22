import { mapOffset, type Patch } from "./patches";
import { ARRAY, entryStart, isContainer, nameOf, nodeAtPath, nodeStartingAt, pathOf, type DocIndex } from "./scan";
import { titleOf } from "./labels";
import { preview } from "./write";

/** One visible line of the tree. */
export interface TreeRow {
  node: number;
  /** Where the entry starts in the text. */
  start: number;
  depth: number;
  kind: number;
  name: string | null;
  /** Position among its siblings. */
  order: number;
  siblings: number;
  /** The parent is a list, so the row has a number instead of a name. */
  item: boolean;
  open: boolean;
  count: number;
  bytes: number;
  preview: string;
  /** What an object in a list is called. */
  title: string | null;
  found: boolean;
}

/** More rows than this are higher than the tallest element browsers can lay out. */
export const MAX_ROWS = 600_000;

/** One change of the text: its patches, and the pieces that only moved somewhere else. */
export interface Round {
  patches: readonly Patch[];
  carried?: readonly { from: number; to: number; at: number }[];
}

/** How the branches that are open now are found again after a change of the text. */
export type Carry =
  /** The text was patched here and there, perhaps several times in a row. */
  | { by: "patches"; rounds: readonly Round[] }
  /** Only spacing changed: the same values in the same order. */
  | { by: "order" }
  /** Everything may be somewhere else. */
  | { by: "path" }
  | { by: "nothing" };

/** What a closed branch says about itself. A list of things is shorter by their names than by their brackets. */
function inShort(doc: DocIndex, node: number, room = 120): string {
  if (doc.kind[node] !== ARRAY) return preview(doc, node, room);
  const names: string[] = [];
  let plain = 0;
  let length = 0;
  let shown = 0;
  const stop = node + doc.size[node];
  for (let child = node + 1; child < stop && length < room && shown < 40; child += doc.size[child], shown++) {
    if (doc.kind[child] > ARRAY) plain++;
    const title = titleOf(doc, child);
    if (title === null) continue;
    names.push(title);
    length += title.length + 2;
  }
  if (names.length && names.length === shown) return names.join(", ") + (shown < doc.count[node] ? ", …" : "");
  // Brackets inside brackets say nothing that the number of items does not say.
  return plain ? preview(doc, node, room) : "";
}

/** The visible rows of a document: which branches are open, and what that adds up to. */
export class TreeRows {
  /** Visible values in reading order, so a row can be found by halving. */
  rows = new Int32Array(0);
  /** Open branches by where they start in the text. Those of a part that is broken right now are kept as well. */
  private open = new Set<number>();
  /** Some branches stayed closed because there would be too many rows. */
  limited = false;

  constructor(private doc: DocIndex) {
    this.openFirst();
  }

  get length() {
    return this.rows.length;
  }

  /** Open the root, and further levels for as long as everything still fits on a screen. */
  private openFirst() {
    const { doc } = this;
    this.open.clear();
    if (!doc.length) return this.refresh();
    let level = isContainer(doc, 0) ? [0] : [];
    let rows = 1;
    for (let depth = 0; level.length && depth < 6; depth++) {
      const more = level.reduce((sum, node) => sum + doc.count[node], 0);
      if (depth > 0 && rows + more > 42) break;
      rows += more;
      const next: number[] = [];
      for (const node of level) {
        this.open.add(doc.start[node]);
        if (rows > 2000) continue;
        const stop = node + doc.size[node];
        for (let child = node + 1; child < stop; child += doc.size[child]) if (doc.kind[child] <= ARRAY && doc.count[child] > 0) next.push(child);
      }
      level = next;
    }
    this.refresh();
  }

  /** Move on to the text after a change, with the same branches open. */
  carry(doc: DocIndex, how: Carry) {
    const before = this.doc;
    this.doc = doc;
    if (how.by === "nothing") return this.openFirst();
    const open = new Set<number>();
    const add = (node: number) => {
      if (node >= 0) open.add(doc.start[node]);
    };
    if (how.by === "patches") {
      for (const offset of this.open) {
        let now = offset;
        for (const { patches, carried } of how.rounds) {
          const kept = carried?.find((piece) => now >= piece.from && now < piece.to);
          now = kept ? kept.at + now - kept.from : mapOffset(patches, now);
          if (now < 0) break;
        }
        if (now >= 0) open.add(now);
      }
      // Replacing the whole text keeps nothing: show the beginning instead of one closed row.
      if (!open.size) return this.openFirst();
    } else {
      let budget = how.by === "path" ? 3000 : Infinity;
      for (const offset of this.open) {
        const node = nodeStartingAt(before, offset);
        if (node < 0 || budget-- <= 0) continue;
        if (how.by === "order") add(node < doc.length ? node : -1);
        else add(nodeAtPath(doc, pathOf(before, node)));
      }
    }
    this.open = open;
    this.refresh();
  }

  isOpen(node: number) {
    return this.open.has(this.doc.start[node]);
  }

  private refresh() {
    const { doc } = this;
    let room = Math.max(256, this.rows.length + 64);
    let rows = new Int32Array(room);
    let count = 0;
    this.limited = false;
    for (let node = 0; node < doc.length; ) {
      if (count === room) {
        room *= 2;
        const larger = new Int32Array(room);
        larger.set(rows);
        rows = larger;
      }
      rows[count++] = node;
      const opens = doc.kind[node] <= ARRAY && doc.count[node] > 0 && this.open.has(doc.start[node]);
      if (opens && count + doc.count[node] > MAX_ROWS) {
        this.limited = true;
        this.open.delete(doc.start[node]);
        node += doc.size[node];
      } else node = opens ? node + 1 : node + doc.size[node];
    }
    this.rows = rows.slice(0, count);
  }

  toggle(node: number, open = !this.isOpen(node)) {
    if (!isContainer(this.doc, node)) return;
    if (open) this.open.add(this.doc.start[node]);
    else this.open.delete(this.doc.start[node]);
    this.refresh();
  }

  /** Open or close a branch with everything in it. */
  toggleAll(node: number, open: boolean) {
    const { doc } = this;
    const stop = node + doc.size[node];
    let rows = 0;
    for (let at = node; at < stop; at++) {
      if (doc.kind[at] > ARRAY || doc.count[at] === 0) continue;
      rows += doc.count[at];
      if (open && rows < MAX_ROWS) this.open.add(doc.start[at]);
      else if (at !== 0 || open) this.open.delete(doc.start[at]);
    }
    // Closing everything leaves the first level visible.
    if (!open && node === 0) this.open.add(doc.start[0]);
    this.refresh();
    if (open && rows >= MAX_ROWS) this.limited = true;
  }

  /** Open the first levels and close everything below them. */
  toDepth(depth: number) {
    const { doc } = this;
    this.open.clear();
    const levels = new Uint16Array(doc.length);
    let rows = 1;
    for (let node = 0; node < doc.length; node++) {
      const up = doc.parent[node];
      levels[node] = up < 0 ? 0 : levels[up] + 1;
      if (levels[node] >= depth || doc.kind[node] > ARRAY || doc.count[node] === 0) continue;
      rows += doc.count[node];
      if (rows > MAX_ROWS) break;
      this.open.add(doc.start[node]);
    }
    this.refresh();
    if (rows > MAX_ROWS) this.limited = true;
  }

  /** The row of a value, or -1 while a branch around it is closed. */
  rowOf(node: number): number {
    let low = 0;
    let high = this.rows.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (this.rows[middle] === node) return middle;
      if (this.rows[middle] < node) low = middle + 1;
      else high = middle - 1;
    }
    return -1;
  }

  /** Open whatever hides a value, and say in which row it is. */
  reveal(node: number): number {
    let changed = false;
    for (let up = this.doc.parent[node]; up >= 0; up = this.doc.parent[up]) {
      const start = this.doc.start[up];
      if (this.open.has(start) && !(this.doc.lines && up === 0)) continue;
      if (!this.open.has(start)) {
        this.open.add(start);
        changed = true;
      }
    }
    if (changed) this.refresh();
    return this.rowOf(node);
  }

  slice(from: number, to: number, found: (node: number) => boolean): TreeRow[] {
    const { doc } = this;
    const out: TreeRow[] = [];
    for (let k = Math.max(0, from); k < Math.min(to, this.rows.length); k++) {
      const node = this.rows[k];
      const up = doc.parent[node];
      let depth = 0;
      for (let at = up; at >= 0; at = doc.parent[at]) depth++;
      const item = up >= 0 && doc.kind[up] === ARRAY;
      const open = doc.kind[node] <= ARRAY && doc.count[node] > 0 && this.isOpen(node);
      out.push({
        node,
        start: entryStart(doc, node),
        depth,
        kind: doc.kind[node],
        name: nameOf(doc, node),
        order: doc.order[node],
        siblings: up >= 0 ? doc.count[up] : 1,
        item,
        open,
        count: doc.count[node],
        bytes: doc.bytes[node],
        preview: open ? "" : inShort(doc, node, 160),
        title: item ? titleOf(doc, node) : null,
        found: found(node),
      });
    }
    return out;
  }
}

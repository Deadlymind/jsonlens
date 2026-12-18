import type { PathSegment } from "./paths";
import { typeOf } from "./transform";
import type { TreeRow, TreeState } from "./types";

/**
 * The tree is kept as a flat list of the rows that are currently visible.
 * Expanding a node splices its children in after it; collapsing removes the
 * run of deeper rows that follows it. The UI only ever asks for the slice of
 * rows that is on screen, so documents with millions of nodes stay cheap.
 */
interface Row {
  v: unknown;
  k: string | number | null;
  d: number;
  p: Row | null;
  e: boolean;
  /** For a "more" placeholder: how many children are not listed. */
  more?: number;
}

/** Keeps the scroll height under browser limits (about 17.8 million px in Firefox). */
export const MAX_ROWS = 600_000;
const MAX_MATCHES = 10_000;
const PREVIEW = 72;

const isContainer = (v: unknown): v is object => v !== null && typeof v === "object";

function childCount(v: unknown): number {
  if (Array.isArray(v)) return v.length;
  if (isContainer(v)) return Object.keys(v).length;
  return 0;
}

function clipString(s: string, max: number): string {
  return s.length > max ? `${JSON.stringify(s.slice(0, max)).slice(0, -1)}…"` : JSON.stringify(s);
}

function inline(v: unknown): string {
  if (typeof v === "string") return clipString(v, 24);
  if (Array.isArray(v)) return v.length ? "[…]" : "[]";
  if (isContainer(v)) return Object.keys(v).length ? "{…}" : "{}";
  return String(v);
}

function preview(v: object): string {
  let out = "";
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const part = inline(v[i]);
      if (out.length + part.length > PREVIEW) return `${out}${out ? ", " : ""}…`;
      out += (out ? ", " : "") + part;
    }
    return out;
  }
  const o = v as Record<string, unknown>;
  for (const k in o) {
    const part = `${k}: ${inline(o[k])}`;
    if (out.length + part.length > PREVIEW) return `${out}${out ? ", " : ""}…`;
    out += (out ? ", " : "") + part;
  }
  return out;
}

const keyOf = (parent: string, k: string | number) => `${parent}\u0001${typeof k === "number" ? "#" : "."}${k}`;

export class TreeEngine {
  private rows: Row[] = [];
  private version = 0;
  private root: unknown = undefined;
  private hasDoc = false;
  private shape = "";
  private needle = "";
  private matches: PathSegment[][] = [];

  private state(truncated = false): TreeState {
    return { rowCount: this.rows.length, version: ++this.version, ...(truncated ? { truncated } : {}) };
  }

  /** The current state without bumping the version. */
  getState(): TreeState {
    return { rowCount: this.rows.length, version: this.version };
  }

  clear(): TreeState {
    this.rows = [];
    this.root = undefined;
    this.hasDoc = false;
    this.matches = [];
    return this.state();
  }

  /** Replace the document, keeping whatever was expanded when the same paths still exist. */
  setDocument(root: unknown, nodeCount: number): TreeState {
    // The same top-level shape means the document was edited or re-formatted, not replaced.
    const shape = Array.isArray(root) ? "[]" : isContainer(root) ? Object.keys(root).slice(0, 50).sort().join("\u0001") : "";
    const keep = this.hasDoc && shape === this.shape ? this.expandedKeys() : null;
    this.shape = shape;
    this.root = root;
    this.hasDoc = true;
    this.matches = [];
    const rootRow: Row = { v: root, k: null, d: 0, p: null, e: false };
    const out: Row[] = [rootRow];
    if (keep) this.build(rootRow, "", (_row, key) => keep.has(key), out);
    if (!keep) {
      // First load: open small documents two levels deep, larger ones one level.
      const depth = nodeCount <= 400 ? 3 : nodeCount <= 5000 ? 2 : 1;
      this.build(rootRow, "", (row) => row.d < depth, out);
    }
    this.rows = out;
    return this.state();
  }

  private pathOf(row: Row): PathSegment[] {
    const path: PathSegment[] = [];
    for (let r: Row | null = row; r && r.k !== null; r = r.p) path.push(r.k);
    return path.reverse();
  }

  private expandedKeys(): Set<string> {
    const keys = new Set<string>();
    for (const row of this.rows) {
      if (!row.e) continue;
      let key = "";
      for (const seg of this.pathOf(row)) key = keyOf(key, seg);
      keys.add(key);
      if (keys.size >= 5000) break;
    }
    return keys;
  }

  private children(row: Row, limit: number): Row[] {
    const v = row.v;
    const out: Row[] = [];
    const d = row.d + 1;
    if (Array.isArray(v)) {
      const n = Math.min(v.length, limit);
      for (let i = 0; i < n; i++) out.push({ v: v[i], k: i, d, p: row, e: false });
      if (n < v.length) out.push({ v: undefined, k: null, d, p: row, e: false, more: v.length - n });
    } else if (isContainer(v)) {
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o);
      const n = Math.min(keys.length, limit);
      for (let i = 0; i < n; i++) out.push({ v: o[keys[i]], k: keys[i], d, p: row, e: false });
      if (n < keys.length) out.push({ v: undefined, k: null, d, p: row, e: false, more: keys.length - n });
    }
    return out;
  }

  /**
   * Append the visible descendants of `row` to `out`, expanding every node the
   * predicate accepts. Returns true when a node was left closed for lack of room.
   */
  private build(row: Row, key: string, want: (row: Row, key: string) => boolean, out: Row[], base = 0): boolean {
    let truncated = false;
    const stack: { row: Row; key: string }[] = [{ row, key }];
    // Depth-first, in document order: children are pushed in reverse.
    // Rows are appended when visited, so a parent is always followed by its subtree.
    const visit = (item: { row: Row; key: string }, isStart: boolean) => {
      const r = item.row;
      if (!isStart) out.push(r);
      if (r.more !== undefined || !isContainer(r.v)) return;
      const n = childCount(r.v);
      if (n === 0 || !want(r, item.key)) return;
      if (base + out.length + stack.length + n > MAX_ROWS) {
        truncated = true;
        return;
      }
      r.e = true;
      const kids = this.children(r, n);
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ row: kids[i], key: keyOf(item.key, kids[i].k as string | number) });
    };
    visit(stack.pop() as { row: Row; key: string }, true);
    while (stack.length) visit(stack.pop() as { row: Row; key: string }, false);
    return truncated;
  }

  private spliceIn(index: number, added: Row[]) {
    this.rows = this.rows.slice(0, index + 1).concat(added, this.rows.slice(index + 1));
  }

  private subtreeEnd(index: number): number {
    const d = this.rows[index].d;
    let j = index + 1;
    while (j < this.rows.length && this.rows[j].d > d) j++;
    return j;
  }

  private expandOne(index: number) {
    const row = this.rows[index];
    if (!row || row.e || row.more !== undefined || childCount(row.v) === 0) return;
    const room = Math.max(MAX_ROWS - this.rows.length - 1, 100);
    row.e = true;
    this.spliceIn(index, this.children(row, room));
  }

  private collapseOne(index: number) {
    const row = this.rows[index];
    if (!row || !row.e) return;
    row.e = false;
    this.rows.splice(index + 1, this.subtreeEnd(index) - index - 1);
  }

  toggle(index: number): TreeState {
    const row = this.rows[index];
    if (row) {
      if (row.e) this.collapseOne(index);
      else this.expandOne(index);
    }
    return this.state();
  }

  /** Expand everything down to `depth` levels (Infinity for all). Depth 0 leaves only the root row. */
  expandToDepth(depth: number): TreeState {
    if (!this.hasDoc) return this.state();
    const rootRow: Row = { v: this.root, k: null, d: 0, p: null, e: false };
    const out: Row[] = [rootRow];
    const truncated = this.build(rootRow, "", (row) => row.d < depth, out);
    this.rows = out;
    return this.state(truncated);
  }

  getRows(start: number, end: number): { rows: TreeRow[]; version: number } {
    // A single-row request past the end resolves to the last row (used by keyboard End and PageDown).
    const s = Math.max(0, Math.min(start, this.rows.length - 1));
    const e = Math.min(this.rows.length, Math.max(end, s + 1));
    const out: TreeRow[] = [];
    for (let i = s; i < e; i++) out.push(this.describe(this.rows[i], i));
    return { rows: out, version: this.version };
  }

  private describe(row: Row, i: number): TreeRow {
    if (row.more !== undefined) {
      return { i, d: row.d, k: null, t: "more", n: row.more, e: false, s: "", m: false, path: this.pathOf(row.p as Row) };
    }
    const t = typeOf(row.v);
    let s: string;
    let n = 0;
    if (t === "object" || t === "array") {
      n = childCount(row.v);
      s = row.e ? "" : preview(row.v as object);
    } else if (t === "string") {
      s = clipString(row.v as string, 400);
    } else {
      s = String(row.v);
    }
    return { i, d: row.d, k: row.k, t, n, e: row.e, s, m: this.needle !== "" && this.hits(row.k, row.v), path: this.pathOf(row) };
  }

  private hits(k: string | number | null, v: unknown): boolean {
    const q = this.needle;
    if (typeof k === "string" && k.toLowerCase().includes(q)) return true;
    if (isContainer(v)) return false;
    return String(v).toLowerCase().includes(q);
  }

  /** Find every key or primitive value that contains the query (case-insensitive). */
  search(query: string): { count: number; capped: boolean; tree: TreeState } {
    this.needle = query.trim().toLowerCase();
    this.matches = [];
    let capped = false;
    if (this.needle && this.hasDoc) {
      const path: PathSegment[] = [];
      const walk = (k: string | number | null, v: unknown) => {
        if (this.matches.length >= MAX_MATCHES) {
          capped = true;
          return;
        }
        if (this.hits(k, v)) this.matches.push(path.slice());
        if (Array.isArray(v)) {
          for (let i = 0; i < v.length && !capped; i++) {
            path.push(i);
            walk(i, v[i]);
            path.pop();
          }
        } else if (isContainer(v)) {
          const o = v as Record<string, unknown>;
          for (const key in o) {
            if (capped) break;
            path.push(key);
            walk(key, o[key]);
            path.pop();
          }
        }
      };
      try {
        walk(null, this.root);
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        capped = true;
      }
    }
    return { count: this.matches.length, capped, tree: this.state() };
  }

  /** Open the ancestors of a search match and return the row it ends up on. */
  reveal(match: number): { index: number; tree: TreeState } {
    const path = this.matches[match];
    if (!path || this.rows.length === 0) return { index: 0, tree: this.state() };
    return { index: this.revealPath(path), tree: this.state() };
  }

  private revealPath(path: PathSegment[]): number {
    let index = 0;
    for (const seg of path) {
      const row = this.rows[index];
      if (!row.e) this.expandOne(index);
      const end = this.subtreeEnd(index);
      let found = -1;
      // Children of collapsed siblings are not in the list, so an array item is usually exactly `seg` rows down.
      const guess = index + 1 + (typeof seg === "number" ? seg : 0);
      if (typeof seg === "number" && guess < end && this.rows[guess].d === row.d + 1 && this.rows[guess].k === seg) {
        found = guess;
      } else {
        for (let j = index + 1; j < end; j++) {
          if (this.rows[j].d === row.d + 1 && this.rows[j].k === seg && this.rows[j].more === undefined) {
            found = j;
            break;
          }
        }
      }
      if (found === -1) return index;
      index = found;
    }
    return index;
  }

  parentOf(index: number): number {
    const row = this.rows[index];
    if (!row) return 0;
    for (let j = index - 1; j >= 0; j--) if (this.rows[j].d < row.d) return j;
    return 0;
  }
}

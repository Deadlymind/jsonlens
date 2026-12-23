import { apart, type Part } from "./apart";
import { toPointer, type PathSegment } from "./paths";
import { decimal } from "./query";
import { ARRAY, NUMBER, OBJECT, TEXT, childrenOf, nameOf, pathOf, rawOf, textOf, type DocIndex } from "./scan";
import { LineSink, StringSink, writeJson } from "./write";

export type ChangeKind = "added" | "removed" | "changed";

export interface Change {
  kind: ChangeKind;
  /** The value on each side, -1 where it does not exist. */
  left: number;
  right: number;
  path: PathSegment[];
  /** The first row that shows this change. */
  row: number;
}

export interface DiffRow {
  kind: "same" | ChangeKind;
  depth: number;
  /** The line on each side, null where that side has nothing. */
  left: string | null;
  right: string | null;
  leftNode: number;
  rightNode: number;
  /** Position in the list of changes, -1 for unchanged lines. */
  change: number;
  /** An unchanged container on one line: how many things it holds, and whether it is a list. */
  fold?: { count: number; list: boolean };
  /** What differs inside of two texts that have words in common. */
  part?: Part | null;
}

export interface DiffResult {
  rows: DiffRow[];
  changes: Change[];
  added: number;
  removed: number;
  changed: number;
  /** Rows or changes were left out of the lists. The counts are exact. */
  truncated: boolean;
}

export interface DiffOptions {
  /** Write unchanged objects and lists in full instead of on one line. */
  full: boolean;
  /** Compare the first item with the first and so on, instead of looking for the item it belongs to. */
  byPosition: boolean;
}

const MAX_ROWS = 150_000;
const MAX_CHANGES = 20_000;
const MAX_LINE = 1_000;

/** Two independent 32-bit hashes per value, so that equal branches are found without walking them again. */
export interface Hashes {
  a: Uint32Array;
  b: Uint32Array;
}

/** Both as one number, for finding partners in long lists: with 32 bits, two of 100,000 names would look alike. */
const keyOf = ({ a, b }: Hashes, node: number) => a[node] * 0x200000 + (b[node] >>> 11);

const stir = (h: number) => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

let first = 0;
let second = 0;
function hashText(text: string, from: number, to: number, seed: number) {
  let a = seed ^ 0x811c9dc5;
  let b = seed ^ 0x9e3779b1;
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) + 0x27d4eb2f;
  }
  first = stir(a);
  second = stir(b);
}

/** Equal hashes mean equal values: the order of names, escapes and the way a number is written do not count. */
export function hashDocument(doc: DocIndex): Hashes {
  const a = new Uint32Array(doc.length);
  const b = new Uint32Array(doc.length);
  const { text, kind, start, end, parent, name, escaped } = doc;
  for (let node = doc.length - 1; node >= 0; node--) {
    const type = kind[node];
    if (type <= ARRAY) {
      // All children come later in the index, so they are already in here.
      a[node] = stir(a[node] ^ (type + 1) ^ (doc.count[node] << 3));
      b[node] = stir(b[node] + type * 0x9e3779b1 + doc.count[node]);
    } else {
      if (type === TEXT && escaped[node] & 1) {
        const words = textOf(doc, node);
        hashText(words, 0, words.length, TEXT);
      } else if (type === TEXT) hashText(text, start[node] + 1, end[node] - 1, TEXT);
      else if (type === NUMBER) {
        const { negative, digits, exponent } = decimal(text.slice(start[node], end[node]));
        const plain = `${negative ? "-" : ""}${digits}e${exponent}`;
        hashText(plain, 0, plain.length, NUMBER);
      } else hashText("", 0, 0, type);
      a[node] = first;
      b[node] = second;
    }
    const up = parent[node];
    if (up < 0) continue;
    if (kind[up] === ARRAY) {
      a[up] = Math.imul(a[up], 31) + a[node];
      b[up] = Math.imul(b[up], 1_000_003) + b[node];
      continue;
    }
    if (escaped[node] & 2) {
      const key = nameOf(doc, node) as string;
      hashText(key, 0, key.length, 7);
    } else hashText(text, name[node] + 1, text.indexOf('"', name[node] + 1), 7);
    a[up] += stir(first ^ Math.imul(a[node], 0x9e3779b1));
    b[up] += stir(second + Math.imul(b[node], 0xc2b2ae35));
  }
  return { a, b };
}

/** A list item or member on the left with the one it belongs to on the right. -1 when there is none. */
type Pair = [left: number, right: number];

const IDENTITIES = ["id", "_id", "uuid", "guid", "key", "code", "sku", "slug", "name", "title", "path", "url", "href"];

class Matcher {
  constructor(
    private left: DocIndex,
    private right: DocIndex,
    private leftHash: Hashes,
    private rightHash: Hashes,
    private byPosition: boolean,
  ) {}

  same(x: number, y: number): boolean {
    return this.leftHash.a[x] === this.rightHash.a[y] && this.leftHash.b[x] === this.rightHash.b[y];
  }

  /** Members by name. What is only on the right stands where it stands there: after its neighbour. */
  members(x: number, y: number): Pair[] {
    const { left, right } = this;
    const theirs = new Map<string, number>();
    const rightChildren = childrenOf(right, y);
    for (const child of rightChildren) theirs.set(nameOf(right, child) as string, child);
    const mine = new Set<string>();
    const leftChildren = childrenOf(left, x);
    for (const child of leftChildren) mine.add(nameOf(left, child) as string);
    const followers = new Map<number, number[]>();
    let previous = -1;
    for (const child of rightChildren) {
      const name = nameOf(right, child) as string;
      if (theirs.get(name) !== child) continue;
      if (mine.has(name)) previous = child;
      else followers.set(previous, [...(followers.get(previous) ?? []), child]);
    }
    const pairs: Pair[] = [];
    const only = (after: number) => followers.get(after)?.forEach((child) => pairs.push([-1, child]));
    only(-1);
    // A repeated name counts once, with its last value, as every parser reads it.
    const last = new Map(leftChildren.map((child) => [nameOf(left, child) as string, child]));
    for (const child of leftChildren) {
      const name = nameOf(left, child) as string;
      if (last.get(name) !== child) continue;
      const partner = theirs.get(name) ?? -1;
      pairs.push([child, partner]);
      if (partner >= 0) only(partner);
    }
    return pairs;
  }

  /** Items of two lists: equal ones find each other even when others were put in between. */
  items(x: number, y: number): Pair[] {
    const a = childrenOf(this.left, x);
    const b = childrenOf(this.right, y);
    if (this.byPosition) return Array.from({ length: Math.max(a.length, b.length) }, (_, k): Pair => [a[k] ?? -1, b[k] ?? -1]);
    const pairs: Pair[] = [];
    let head = 0;
    while (head < a.length && head < b.length && this.same(a[head], b[head])) {
      pairs.push([a[head], b[head]]);
      head++;
    }
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && this.same(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
    const middleA = a.slice(head, a.length - tail);
    const middleB = b.slice(head, b.length - tail);
    const identity = this.identity(middleA, middleB);
    if (identity) this.align(middleA, middleB, identity[0], identity[1], pairs, true, 0);
    else this.align(middleA, middleB, middleA.map((node) => keyOf(this.leftHash, node)), middleB.map((node) => keyOf(this.rightHash, node)), pairs, false, 0);
    for (let k = tail; k > 0; k--) pairs.push([a[a.length - k], b[b.length - k]]);
    return pairs;
  }

  /** The member that tells the objects of both lists apart: present everywhere and never the same twice. */
  private identity(a: number[], b: number[]): [number[], number[]] | null {
    if (!a.length || !b.length) return null;
    for (const name of IDENTITIES) {
      const x = this.identities(this.left, this.leftHash, a, name);
      const y = x && this.identities(this.right, this.rightHash, b, name);
      if (x && y) return [x, y];
    }
    return null;
  }

  private identities(doc: DocIndex, hashes: Hashes, nodes: number[], name: string): number[] | null {
    const wanted = `"${name}"`;
    const out: number[] = [];
    const seen = new Set<number>();
    for (const node of nodes) {
      if (doc.kind[node] !== OBJECT) return null;
      const stop = node + doc.size[node];
      let found = -1;
      for (let child = node + 1; child < stop; child += doc.size[child]) {
        if (doc.text.startsWith(wanted, doc.name[child])) {
          found = child;
          break;
        }
      }
      if (found < 0 || doc.kind[found] <= ARRAY) return null;
      const key = keyOf(hashes, found);
      if (seen.has(key)) return null;
      seen.add(key);
      out.push(key);
    }
    return out;
  }

  /** Pair equal keys in order, then deal with what lies between them. */
  private align(a: number[], b: number[], keysA: number[], keysB: number[], out: Pair[], exact: boolean, level: number) {
    let from = 0;
    while (from < a.length && from < b.length && keysA[from] === keysB[from]) out.push([a[from], b[from++]]);
    if (from) {
      a = a.slice(from);
      b = b.slice(from);
      keysA = keysA.slice(from);
      keysB = keysB.slice(from);
    }
    if (!a.length || !b.length || level > 40) return this.leftOver(a, b, out, exact);
    const anchors = a.length * b.length <= 160_000 ? longestCommon(keysA, keysB) : uniqueCommon(keysA, keysB);
    if (!anchors.length) return this.leftOver(a, b, out, exact);
    let i = 0;
    let j = 0;
    const small = a.length * b.length <= 160_000;
    for (const [nextI, nextJ] of [...anchors, [a.length, b.length] as Pair]) {
      if (small) this.leftOver(a.slice(i, nextI), b.slice(j, nextJ), out, exact);
      else this.align(a.slice(i, nextI), b.slice(j, nextJ), keysA.slice(i, nextI), keysB.slice(j, nextJ), out, exact, level + 1);
      if (nextI < a.length) out.push([a[nextI], b[nextJ]]);
      i = nextI + 1;
      j = nextJ + 1;
    }
  }

  /** No partner was found. Items with an identity are gone or new; others were probably changed, one by one. */
  private leftOver(a: number[], b: number[], out: Pair[], exact: boolean) {
    const paired = exact ? 0 : Math.min(a.length, b.length);
    for (let k = 0; k < paired; k++) {
      if (this.left.kind[a[k]] <= ARRAY === this.right.kind[b[k]] <= ARRAY) out.push([a[k], b[k]]);
      else out.push([a[k], -1], [-1, b[k]]);
    }
    for (let k = paired; k < a.length; k++) out.push([a[k], -1]);
    for (let k = paired; k < b.length; k++) out.push([-1, b[k]]);
  }
}

/** Longest common subsequence by the classic table. */
function longestCommon(a: number[], b: number[]): Pair[] {
  const wide = b.length + 1;
  const best = new Uint32Array((a.length + 1) * wide);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      best[i * wide + j] = a[i] === b[j] ? best[(i + 1) * wide + j + 1] + 1 : Math.max(best[(i + 1) * wide + j], best[i * wide + j + 1]);
    }
  }
  const out: Pair[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (best[(i + 1) * wide + j] >= best[i * wide + j + 1]) i++;
    else j++;
  }
  return out;
}

/** For long lists: keys that occur once on both sides, and of those the longest run that is in order. */
function uniqueCommon(a: number[], b: number[]): Pair[] {
  const places = (keys: number[]) => {
    const map = new Map<number, number>();
    keys.forEach((key, k) => map.set(key, map.has(key) ? -1 : k));
    return map;
  };
  const inA = places(a);
  const inB = places(b);
  const shared: Pair[] = [];
  a.forEach((key, i) => {
    const j = inB.get(key);
    if (inA.get(key) === i && j !== undefined && j >= 0) shared.push([i, j]);
  });
  // Longest increasing run of positions on the right.
  const tails: number[] = [];
  const before = new Int32Array(shared.length).fill(-1);
  shared.forEach(([, j], k) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (shared[tails[middle]][1] < j) low = middle + 1;
      else high = middle;
    }
    if (low > 0) before[k] = tails[low - 1];
    tails[low] = k;
  });
  const out: Pair[] = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = before[k]) out.push(shared[k]);
  return out.reverse();
}

const holds = (doc: DocIndex, node: number) => doc.kind[node] <= ARRAY;

function matcherFor(left: DocIndex, right: DocIndex, byPosition: boolean) {
  return new Matcher(left, right, hashDocument(left), hashDocument(right), byPosition);
}

/** Compare two documents by what they mean: spacing and the order of names never count. */
export function compareDocuments(left: DocIndex, right: DocIndex, options: DiffOptions): DiffResult {
  const matcher = matcherFor(left, right, options.byPosition);
  const rows: DiffRow[] = [];
  const changes: Change[] = [];
  const count = { added: 0, removed: 0, changed: 0 };
  let truncated = false;

  const push = (row: DiffRow) => {
    if (rows.length < MAX_ROWS) rows.push(row);
    else truncated = true;
  };
  const record = (kind: ChangeKind, x: number, y: number): number => {
    count[kind]++;
    if (changes.length >= MAX_CHANGES) {
      truncated = true;
      return MAX_CHANGES - 1;
    }
    changes.push({ kind, left: x, right: y, path: x >= 0 ? pathOf(left, x) : pathOf(right, y), row: Math.min(rows.length, MAX_ROWS - 1) });
    return changes.length - 1;
  };

  /** A value written out over several lines, with its name. Stops where nobody would read on. */
  const written = (doc: DocIndex, node: number): string[] => {
    const sink = new LineSink(MAX_ROWS - rows.length + 1, MAX_LINE);
    const name = nameOf(doc, node);
    if (name !== null) sink.add(`${JSON.stringify(name)}: `, "name", node);
    writeJson(doc, node, { indent: "  ", width: 0, list: true }, sink);
    return sink.finish().map((line) => " ".repeat(line.indent) + line.tokens.map((token) => token.text).join(""));
  };
  const label = (doc: DocIndex, node: number) => {
    const name = nameOf(doc, node);
    return name === null ? "" : `${JSON.stringify(name)}: `;
  };

  const walk = (x: number, y: number, depth: number) => {
    if (y < 0) {
      const change = record("removed", x, y);
      for (const line of written(left, x)) push({ kind: "removed", depth, left: line, right: null, leftNode: x, rightNode: -1, change });
      return;
    }
    if (x < 0) {
      const change = record("added", x, y);
      for (const line of written(right, y)) push({ kind: "added", depth, left: null, right: line, leftNode: -1, rightNode: y, change });
      return;
    }
    if (matcher.same(x, y)) {
      const row = { kind: "same", depth, leftNode: x, rightNode: y, change: -1 } as const;
      if (holds(left, x) && !options.full && left.count[x] > 0) {
        const text = label(left, x);
        push({ ...row, left: text, right: text, fold: { count: left.count[x], list: left.kind[x] === ARRAY } });
        return;
      }
      // The order of names can differ, so each side shows its own text.
      const one = written(left, x);
      const two = written(right, y);
      for (let k = 0; k < Math.max(one.length, two.length); k++) push({ ...row, left: one[k] ?? "", right: two[k] ?? "" });
      return;
    }
    if (holds(left, x) && left.kind[x] === right.kind[y]) {
      const list = left.kind[x] === ARRAY;
      const row = { kind: "same", depth, leftNode: x, rightNode: y, change: -1 } as const;
      push({ ...row, left: label(left, x) + (list ? "[" : "{"), right: label(right, y) + (list ? "[" : "{") });
      for (const [i, j] of list ? matcher.items(x, y) : matcher.members(x, y)) walk(i, j, depth + 1);
      push({ ...row, left: list ? "]" : "}", right: list ? "]" : "}" });
      return;
    }
    const change = record("changed", x, y);
    const one = written(left, x);
    const two = written(right, y);
    const part = left.kind[x] === TEXT && right.kind[y] === TEXT ? apart(one[0], two[0], label(left, x).length + 1) : null;
    for (let k = 0; k < Math.max(one.length, two.length); k++) push({ kind: "changed", depth, left: one[k] ?? null, right: two[k] ?? null, leftNode: x, rightNode: y, change, part });
  };

  if (left.length && right.length) walk(0, 0, 0);
  return { rows, changes, ...count, truncated };
}

/** One step of a JSON Patch. `value` is JSON text, so that it keeps every digit. */
export interface PatchStep {
  op: "add" | "remove" | "replace";
  path: string;
  value?: string;
  /** Which change of the comparison this step belongs to. */
  change: number;
}

/** The steps that turn the left document into the right one (RFC 6902), in the order of the comparison. */
export function patchSteps(left: DocIndex, right: DocIndex, options: Pick<DiffOptions, "byPosition">): PatchStep[] {
  const matcher = matcherFor(left, right, options.byPosition);
  const steps: PatchStep[] = [];
  let change = 0;
  const value = (node: number) => {
    if (right.kind[node] > ARRAY) return rawOf(right, node);
    const sink = new StringSink();
    writeJson(right, node, { indent: "", width: 0, list: true }, sink);
    return sink.toString();
  };
  const walk = (x: number, y: number, path: PathSegment[]) => {
    if (matcher.same(x, y)) return;
    if (!holds(left, x) || left.kind[x] !== right.kind[y]) {
      steps.push({ op: "replace", path: toPointer(path), value: value(y), change: change++ });
      return;
    }
    if (left.kind[x] === OBJECT) {
      for (const [i, j] of matcher.members(x, y)) {
        const next = [...path, (i >= 0 ? nameOf(left, i) : nameOf(right, j)) as string];
        if (j < 0) steps.push({ op: "remove", path: toPointer(next), change: change++ });
        else if (i < 0) steps.push({ op: "add", path: toPointer(next), value: value(j), change: change++ });
        else walk(i, j, next);
      }
      return;
    }
    // Everything before `at` is finished; the next item of the left list is at `at`.
    let at = 0;
    for (const [i, j] of matcher.items(x, y)) {
      if (j < 0) steps.push({ op: "remove", path: toPointer([...path, at]), change: change++ });
      else if (i < 0) steps.push({ op: "add", path: toPointer([...path, at++]), value: value(j), change: change++ });
      else walk(i, j, [...path, at++]);
    }
  };
  if (left.length && right.length) walk(0, 0, []);
  return steps;
}

/** A JSON Patch document, one step per line. */
export function patchText(steps: readonly PatchStep[]): string {
  if (!steps.length) return "[]";
  const lines = steps.map(({ op, path, value }) => `  { "op": "${op}", "path": ${JSON.stringify(path)}${value === undefined ? "" : `, "value": ${value}`} }`);
  return `[\n${lines.join(",\n")}\n]`;
}

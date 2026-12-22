import { toJsonPath, type PathSegment } from "./paths";

export type DiffKind = "same" | "added" | "removed" | "changed";

export interface DiffRow {
  /** Nesting depth, used for indentation. */
  d: number;
  kind: DiffKind;
  /** Text for the left (original) side, or null when that side has nothing on this row. */
  l: string | null;
  /** Text for the right (changed) side. */
  r: string | null;
}

export interface DiffChange {
  kind: Exclude<DiffKind, "same">;
  path: string;
  /** Index of the first row that shows this change. */
  row: number;
}

export interface DiffResult {
  rows: DiffRow[];
  changes: DiffChange[];
  added: number;
  removed: number;
  changed: number;
  /** True when the row or change list was cut off for display. Counts stay exact. */
  truncated: boolean;
}

export interface DiffOptions {
  /** Print unchanged objects and arrays in full instead of a one-line summary. */
  expandSame: boolean;
}

const MAX_ROWS = 150_000;
const MAX_CHANGES = 20_000;
const MAX_LINE = 1_000;

const isContainer = (v: unknown): v is object => v !== null && typeof v === "object";

function clip(s: string): string {
  return s.length > MAX_LINE ? `${s.slice(0, MAX_LINE)}… (${s.length.toLocaleString("en")} characters)` : s;
}

function summary(v: object): string {
  if (Array.isArray(v)) return v.length === 0 ? "[]" : `[ … ]  ${v.length.toLocaleString("en")} ${v.length === 1 ? "item" : "items"}`;
  const n = Object.keys(v).length;
  return n === 0 ? "{}" : `{ … }  ${n.toLocaleString("en")} ${n === 1 ? "key" : "keys"}`;
}

/**
 * Structural comparison of two JSON values. Object key order is ignored;
 * array items are compared position by position.
 */
export function diffJson(a: unknown, b: unknown, options: DiffOptions): DiffResult {
  const rows: DiffRow[] = [];
  const changes: DiffChange[] = [];
  const count = { added: 0, removed: 0, changed: 0 };
  let truncated = false;

  // Equality is memoised on the left-hand container: in a position-aligned walk each
  // left node is only ever compared with one right node.
  const memo = new WeakMap<object, boolean>();
  const equal = (x: unknown, y: unknown): boolean => {
    if (x === y) return true;
    if (!isContainer(x) || !isContainer(y)) return false;
    const known = memo.get(x);
    if (known !== undefined) return known;
    let result = true;
    const xa = Array.isArray(x);
    if (xa !== Array.isArray(y)) result = false;
    else if (xa) {
      const ya = y as unknown[];
      if (x.length !== ya.length) result = false;
      // Compare every item even after a mismatch is found so nested results are memoised.
      const len = Math.min(x.length, ya.length);
      for (let i = 0; i < len; i++) if (!equal(x[i], ya[i])) result = false;
    } else {
      const xo = x as Record<string, unknown>;
      const yo = y as Record<string, unknown>;
      const xk = Object.keys(xo);
      if (xk.length !== Object.keys(yo).length) result = false;
      for (const k of xk) {
        if (!Object.prototype.hasOwnProperty.call(yo, k)) result = false;
        else if (!equal(xo[k], yo[k])) result = false;
      }
    }
    memo.set(x, result);
    return result;
  };

  const push = (row: DiffRow) => {
    if (rows.length < MAX_ROWS) rows.push(row);
    else truncated = true;
  };

  const lines = (prefix: string, v: unknown): string[] => {
    const text = JSON.stringify(v, null, 2) ?? "null";
    const out = text.split("\n");
    out[0] = prefix + out[0];
    return out.map(clip);
  };

  const record = (kind: DiffChange["kind"], path: PathSegment[]) => {
    count[kind]++;
    if (changes.length < MAX_CHANGES) changes.push({ kind, path: toJsonPath(path), row: Math.min(rows.length, MAX_ROWS - 1) });
    else truncated = true;
  };

  const label = (key: PathSegment | null) => (typeof key === "string" ? `${JSON.stringify(key)}: ` : "");

  const walk = (key: PathSegment | null, x: unknown, y: unknown, hasX: boolean, hasY: boolean, d: number, path: PathSegment[]) => {
    const prefix = label(key);
    if (!hasY) {
      record("removed", path);
      for (const line of lines(prefix, x)) push({ d, kind: "removed", l: line, r: null });
      return;
    }
    if (!hasX) {
      record("added", path);
      for (const line of lines(prefix, y)) push({ d, kind: "added", l: null, r: line });
      return;
    }
    if (equal(x, y)) {
      if (!isContainer(x)) {
        const text = clip(prefix + JSON.stringify(x));
        push({ d, kind: "same", l: text, r: text });
      } else if (options.expandSame) {
        // Key order may differ between the sides, so each side prints its own text.
        const left = lines(prefix, x);
        const right = lines(prefix, y);
        for (let i = 0; i < left.length; i++) push({ d, kind: "same", l: left[i], r: right[i] ?? left[i] });
      } else {
        const text = prefix + summary(x);
        push({ d, kind: "same", l: text, r: text });
      }
      return;
    }
    const xa = Array.isArray(x);
    const ya = Array.isArray(y);
    if (isContainer(x) && isContainer(y) && xa === ya) {
      const open = prefix + (xa ? "[" : "{");
      push({ d, kind: "same", l: open, r: open });
      if (xa && ya) {
        const len = Math.max(x.length, y.length);
        for (let i = 0; i < len; i++) walk(i, x[i], y[i], i < x.length, i < y.length, d + 1, [...path, i]);
      } else {
        const xo = x as Record<string, unknown>;
        const yo = y as Record<string, unknown>;
        const has = Object.prototype.hasOwnProperty;
        for (const k of Object.keys(xo)) walk(k, xo[k], yo[k], true, has.call(yo, k), d + 1, [...path, k]);
        for (const k of Object.keys(yo)) if (!has.call(xo, k)) walk(k, undefined, yo[k], false, true, d + 1, [...path, k]);
      }
      const close = xa ? "]" : "}";
      push({ d, kind: "same", l: close, r: close });
      return;
    }
    record("changed", path);
    const left = lines(prefix, x);
    const right = lines(prefix, y);
    const len = Math.max(left.length, right.length);
    for (let i = 0; i < len; i++) push({ d, kind: "changed", l: left[i] ?? null, r: right[i] ?? null });
  };

  walk(null, a, b, true, true, 0, []);
  return { rows, changes, ...count, truncated };
}

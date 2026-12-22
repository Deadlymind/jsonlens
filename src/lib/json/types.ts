import type { ConvertOptions, ConvertResult, SourceFormat, TargetFormat } from "./convert";
import type { DiffOptions, DiffResult } from "./diff";
import type { PathSegment } from "./paths";
import type { DocStats, Indent, JsonType } from "./transform";
import type { JsonError } from "./validate";

export interface TreeRow {
  /** Index in the flat list of visible rows. */
  i: number;
  /** Depth. The root is 0. */
  d: number;
  /** Property name, array index, or null for the root. */
  k: string | number | null;
  /** "more" marks a placeholder for children that are not listed. */
  t: JsonType | "more";
  /** Number of children for objects and arrays (hidden count for "more"). */
  n: number;
  /** Expanded. */
  e: boolean;
  /** Display text: the primitive value, or a one-line preview of a container. */
  s: string;
  /** The key or value matches the current search. */
  m: boolean;
  path: PathSegment[];
}

export interface TreeState {
  rowCount: number;
  /** Changes whenever rows, expansion or search highlighting change. */
  version: number;
  /** A bulk expand stopped early because of the row limit. */
  truncated?: boolean;
}

export type TransformOp = "format" | "minify" | "sort" | "escape" | "unescape" | "repair";

export type LoadResult =
  | { ok: true; bytes: number; stats: DocStats; tree: TreeState; ms: number }
  | { ok: false; bytes: number; error: JsonError; tree: TreeState };

export type TransformResult = { ok: true; text: string; fixes?: string[] } | { ok: false; error: JsonError | { message: string } };

export type QueryResponse =
  | { ok: true; count: number; truncated: boolean; text: string; paths: string; shown: number; pathsShown: number; ms: number }
  | { ok: false; message: string; position?: number };

export type DiffResponse =
  | { ok: true; result: DiffResult; ms: number }
  | { ok: false; side: "left" | "right"; error: JsonError };

export interface RequestMap {
  load: { req: { text: string }; res: LoadResult };
  transform: { req: { op: TransformOp; indent: Indent }; res: TransformResult };
  rows: { req: { start: number; end: number }; res: { rows: TreeRow[]; version: number } };
  toggle: { req: { index: number }; res: TreeState };
  expandAll: { req: null; res: TreeState };
  expandDepth: { req: { depth: number }; res: TreeState };
  search: { req: { query: string }; res: { count: number; capped: boolean; tree: TreeState } };
  reveal: { req: { match: number }; res: { index: number; tree: TreeState } };
  parentOf: { req: { index: number }; res: { index: number } };
  valueAt: { req: { path: PathSegment[] }; res: { text: string } };
  query: { req: { expression: string }; res: QueryResponse };
  diff: { req: { left: string; right: string; options: DiffOptions }; res: DiffResponse };
  convert: { req: { text: string; from: SourceFormat; to: TargetFormat; options: ConvertOptions }; res: ConvertResult };
  sample: { req: { megabytes: number }; res: { text: string } };
}

export type RequestType = keyof RequestMap;

export interface WireRequest {
  id: number;
  type: RequestType;
  payload: unknown;
}

export interface WireResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

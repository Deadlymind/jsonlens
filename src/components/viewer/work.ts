import type { Notation } from "@/lib/files";
import type { CsvReading } from "@/lib/json/foreign";
import type { PathSegment } from "@/lib/json/paths";
import type { InferOptions } from "@/lib/json/schema";
import type { ExportFormat, ExportOptions } from "@/lib/json/session";
import type { View } from "@/lib/json/table";

// What each tool of the workspace is working on. It lives above the tools, so that nothing is lost on the way between them.

export interface Named {
  name: string;
  text: string;
}

export interface Comparison {
  left: Named;
  right: Named;
  /** Write unchanged objects and lists in full. */
  full: boolean;
  byPosition: boolean;
  /** Both texts are put away, so that the result has all the room. */
  away: boolean;
}

export type Target = Extract<ExportFormat, "json" | "lines" | "yaml" | "csv" | "types">;

export interface Conversion {
  input: Named;
  from: Notation;
  to: Target;
  reading: CsvReading;
  writing: ExportOptions;
}

export interface Checking {
  schema: Named;
  options: InferOptions;
}

export interface TableView extends View {
  /** The list somebody asked for. Null follows the selection. */
  path: PathSegment[] | null;
  hidden: readonly string[];
}

const NOTHING: Named = { name: "", text: "" };

export const newComparison: Comparison = { left: NOTHING, right: NOTHING, full: false, byPosition: false, away: false };
export const newConversion: Conversion = {
  input: NOTHING,
  from: "json",
  to: "yaml",
  reading: { delimiter: "auto", header: true, nested: true, detect: true },
  writing: { indent: "2", sort: false, delimiter: ",", header: true, nested: true, rootName: "Root" },
};
export const newChecking: Checking = { schema: NOTHING, options: { formats: true, choices: true, closed: false } };
export const newTableView: TableView = { path: null, sort: null, filters: {}, hidden: [] };

export const ENDINGS: Record<Target, string> = { json: "json", lines: "jsonl", yaml: "yaml", csv: "csv", types: "ts" };
export const FORMAT_NAMES: Record<Target, string> = { json: "JSON", lines: "JSON Lines", yaml: "YAML", csv: "CSV", types: "TypeScript" };
export const TYPES: Record<string, string> = { json: "application/json", jsonl: "application/x-ndjson", yaml: "text/yaml", csv: "text/csv", ts: "text/plain", txt: "text/plain" };

/** The name of a file without its ending. */
export const stem = (name: string) => name.replace(/\.[a-z0-9]{1,8}$/i, "");

/** What the converted text is called. */
export const outputName = ({ input, to }: Conversion) => `${stem(input.name) || "converted"}.${ENDINGS[to]}`;

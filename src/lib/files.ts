import type { Hint } from "./json/session";

/** Endings that this app opens. YAML and CSV are converted on the way in. */
export const ACCEPT = ".json,.jsonl,.ndjson,.geojson,.jsonc,.json5,.topojson,.webmanifest,.har,.ipynb,.map,.txt,.yaml,.yml,.csv,.tsv,application/json,text/plain";
export const MOST_BYTES = 200_000_000;

export class FileError extends Error {}

export const endingOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

export type Notation = "json" | "yaml" | "csv";
export function notationOf(name: string): Notation {
  const ending = endingOf(name);
  return ending === "yaml" || ending === "yml" ? "yaml" : ending === "csv" || ending === "tsv" ? "csv" : "json";
}
export const hintOf = (name: string): Hint => (["jsonl", "ndjson"].includes(endingOf(name)) ? "lines" : "auto");

/** Read a text file. Windows programs still write UTF-16, which starts with a mark. */
export async function readText(file: File): Promise<string> {
  if (file.size > MOST_BYTES) throw new FileError("This file is larger than 200 MB, which is more than a browser tab can handle.");
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new FileError("The browser could not read this file. It may have been moved or changed.");
  }
  const [a, b] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  const encoding = a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : "utf-8";
  const text = new TextDecoder(encoding).decode(buffer);
  // A picture or a program that was renamed: there is nothing to show.
  if (text.slice(0, 4000).includes("\u0000")) throw new FileError("This is not a text file, so there is no JSON in it.");
  return text;
}

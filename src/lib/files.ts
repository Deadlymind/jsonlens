import type { Hint } from "./json/session";

/** Endings that this app opens. YAML and CSV are converted on the way in. */
export const ACCEPT = ".json,.jsonl,.ndjson,.geojson,.jsonc,.json5,.topojson,.webmanifest,.har,.ipynb,.map,.txt,.yaml,.yml,.csv,.tsv,application/json,text/plain";
export const MOST_BYTES = 200_000_000;

export class FileError extends Error {}

export const endingOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
/** The name of a file without its ending. */
export const stem = (name: string) => name.replace(/\.[a-z0-9]{1,8}$/i, "");

export type Notation = "json" | "yaml" | "csv";
export const NOTATIONS: Record<Notation, string> = { json: "JSON", yaml: "YAML", csv: "CSV" };

export function notationOf(name: string): Notation {
  const ending = endingOf(name);
  return ending === "yaml" || ending === "yml" ? "yaml" : ending === "csv" || ending === "tsv" ? "csv" : "json";
}
/** Whether the ending of a name says what is in the file. */
export const isTelling = (name: string) => /\.(json|jsonl|ndjson|geojson|jsonc|json5|topojson|webmanifest|har|ipynb|map|ya?ml|[ct]sv)$/i.test(name);

/** How many of these signs are in each record, outside of quotes. */
function countIn(records: string, sign: string): number[] {
  const counts = [0];
  let quoted = false;
  for (const letter of records) {
    if (letter === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (letter === sign) counts[counts.length - 1]++;
    else if (letter === "\n") counts.push(0);
  }
  return counts;
}

const LOOK_AT = 20_000;
/** `name: value`, `name:`, `- item`, with any indentation. */
const YAML_LINE = /^\s*(- |-$|(?:- )*(?:"[^"]*"|'[^']*'|[^\s"'#:,[\]{}<>=&*!|%@`][^:,"'{}<>=]{0,60}):(\s|$))/;

/** What a text is written in when nobody says so. JSON whenever there is a doubt: that can be mended. */
export function guessNotation(text: string): Notation {
  const start = text.slice(0, LOOK_AT).replace(/^\uFEFF?\s*/, "");
  if (/^(---\s|%YAML)/.test(start)) return "yaml";
  if (!start || /^([[{<|]|\/[/*]|"[^"\n]*"\s*:)/.test(start)) return "json";
  const lines = start.split(/\r\n?|\n/);
  // The last line may have been cut in the middle.
  if (text.length > LOOK_AT) lines.pop();
  const filled = lines.filter((line) => line.trim());
  // Brackets that open on one line and close on another belong to JSON, or to the code around it.
  if (filled.some((line) => /[[{]\s*$|^\s*[\]}]/.test(line))) return "json";

  const said = filled.filter((line) => !/^\s*#/.test(line));
  const own = said.filter((line) => YAML_LINE.test(line));
  // What is left over may be the rest of a long text, which is indented.
  const fitting = said.filter((line) => YAML_LINE.test(line) || /^\s+\S/.test(line));
  if (own.length && fitting.length >= said.length * 0.9 && said.filter((line) => /,\s*$/.test(line)).length < said.length / 2) return "yaml";

  const records = filled.join("\n");
  for (const sign of ["\t", ";", ","]) {
    const counts = countIn(records, sign);
    if (counts.length < 2 || !counts[0] || counts.filter((count) => count === counts[0]).length < counts.length * 0.9) continue;
    if (sign !== "\t") {
      // In a sentence there is a space behind the comma, and in a program the line ends with the sign.
      if (records.split(`${sign} `).length - 1 >= (records.split(sign).length - 1) / 2) continue;
      if (filled.filter((line) => line.trimEnd().endsWith(sign)).length > filled.length / 2) continue;
    }
    return "csv";
  }
  return "json";
}
export const hintOf = (name: string): Hint => (["jsonl", "ndjson"].includes(endingOf(name)) ? "lines" : "auto");

/** A text that came out of a file, and what had to be done for it. */
export interface TextFile {
  text: string;
  /** What the letters were written in, when that was not UTF-8. */
  coding: "UTF-16" | "Windows-1252" | null;
  /** Letters that are broken in the file itself. They are � now. */
  lost: number;
}

/** UTF-16 that does not begin with its mark: JSON starts with two plain letters, so every other byte is empty. */
const looksWide = ([a, b, c, d]: Uint8Array) => (a === 0 && b && c === 0 && d ? "utf-16be" : a && b === 0 && c && d === 0 ? "utf-16le" : null);

/** Read a text file. Windows programs still write UTF-16 and Windows-1252. */
export async function readText(file: File): Promise<TextFile> {
  if (file.size > MOST_BYTES) throw new FileError("This file is larger than 200 MB, which is more than a browser tab can handle.");
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new FileError("The browser could not read this file. It may have been moved or changed.");
  }
  const start = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  const [a, b] = start;
  const wide = a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : looksWide(start);
  let text: string;
  let coding: TextFile["coding"] = wide ? "UTF-16" : null;
  let lost = 0;
  if (wide) text = new TextDecoder(wide).decode(buffer);
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      // Older programs write one byte for each letter. A UTF-8 file with some damage has more good letters than broken ones.
      text = new TextDecoder().decode(buffer);
      lost = text.split("\uFFFD").length - 1;
      if ((text.match(/[^\u0000-\u007F\uFFFD]/g)?.length ?? 0) < lost) {
        text = new TextDecoder("windows-1252").decode(buffer);
        coding = "Windows-1252";
        lost = 0;
      }
    }
  }
  // A picture or a program that was renamed: there is nothing to show.
  if (text.slice(0, 4000).includes("\u0000")) throw new FileError("This is not a text file, so there is no JSON in it.");
  return { text, coding, lost };
}

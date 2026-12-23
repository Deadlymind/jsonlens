import { readCsv, readYaml } from "./engine";
import { guessNotation, isTelling, notationOf, readText, stem, type Notation, type TextFile } from "./files";
import type { CsvReading } from "./json/csv";
import type { Note } from "./json/notes";

/** A text on its way in. */
export interface Incoming {
  name: string;
  text: string;
  notation: Notation;
  /** Nobody named the notation, it was guessed from the text. */
  guessed: boolean;
  /** Only for a file: how its letters were written. */
  file?: Omit<TextFile, "text">;
}

/** How a table is read when nobody chose anything else. */
export const READING: CsvReading = { delimiter: "auto", header: true, nested: true, detect: true };

export async function fromFile(file: File): Promise<Incoming> {
  const { name } = file;
  const { text, ...how } = await readText(file);
  const guessed = !isTelling(name);
  return { name, text, notation: guessed ? guessNotation(text) : notationOf(name), guessed, file: how };
}

export function fromText(text: string): Incoming {
  const notation = guessNotation(text);
  return { name: `pasted.${notation}`, text, notation, guessed: true };
}

/** Whatever it was, as JSON, what it was read as, and what could not be carried over exactly. */
export interface AsJson {
  name: string;
  text: string;
  from: Notation;
  notes: readonly Note[];
}

/** After a wrong guess the text stays as it is. */
export async function asJson({ name, text, notation, guessed }: Incoming): Promise<AsJson> {
  if (notation === "json") return { name, text, from: notation, notes: [] };
  const now = `${stem(name)}.json`;
  try {
    return { name: now, from: notation, ...(notation === "yaml" ? await readYaml(text) : await readCsv(text, READING)) };
  } catch (error) {
    if (!guessed) throw error;
    return { name: now, text, from: "json", notes: [] };
  }
}

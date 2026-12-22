import { readCsv, readYaml } from "./engine";
import { guessNotation, isTelling, notationOf, readText, stem, type Notation } from "./files";
import type { CsvReading } from "./json/foreign";

/** A text on its way in. */
export interface Incoming {
  name: string;
  text: string;
  notation: Notation;
  /** Nobody named the notation, it was guessed from the text. */
  guessed: boolean;
}

/** How a table is read when nobody chose anything else. */
export const READING: CsvReading = { delimiter: "auto", header: true, nested: true, detect: true };

export async function fromFile(file: File): Promise<Incoming> {
  const { name } = file;
  const text = await readText(file);
  const guessed = !isTelling(name);
  return { name, text, notation: guessed ? guessNotation(text) : notationOf(name), guessed };
}

export function fromText(text: string): Incoming {
  const notation = guessNotation(text);
  return { name: `pasted.${notation}`, text, notation, guessed: true };
}

/** Whatever it was, as JSON, and what it was read as. After a wrong guess the text stays as it is. */
export async function asJson({ name, text, notation, guessed }: Incoming): Promise<{ name: string; text: string; from: Notation }> {
  if (notation === "json") return { name, text, from: notation };
  const now = `${stem(name)}.json`;
  try {
    return { name: now, text: notation === "yaml" ? await readYaml(text) : await readCsv(text, READING), from: notation };
  } catch (error) {
    if (!guessed) throw error;
    return { name: now, text, from: "json" };
  }
}

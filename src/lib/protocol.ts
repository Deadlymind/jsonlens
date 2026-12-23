import { ForeignError, type CsvReading } from "./json/csv";
import { EditError } from "./json/edit";
import { MendError } from "./json/mend";
import type { Note } from "./json/notes";
import { inEnglish, type Said } from "./json/said";
import type { JsonError } from "./json/scan";
import { NotPossible, type Session } from "./json/session";

// What the page and its workers say to each other.

/** Everything a document can be asked. */
export type Ask = keyof Session;

/** Why something did not work, in a form that survives the way out of a worker. */
export interface Trouble {
  kind: "edit" | "possible" | "mend" | "foreign" | "memory" | "other";
  said: Said;
  /** Where in the text, when that is known. */
  fault?: JsonError;
  line?: number;
  column?: number;
  /** Code of the YAML parser. */
  code?: string;
}

export class EngineError extends Error {
  constructor(readonly trouble: Trouble) {
    super(inEnglish(trouble.said));
  }
}

export function troubleOf(error: unknown): Trouble {
  if (error instanceof EngineError) return error.trouble;
  if (error instanceof EditError) return { kind: "edit", said: error.said };
  if (error instanceof NotPossible) return { kind: "possible", said: error.said };
  if (error instanceof MendError) return { kind: "mend", said: error.error.said, fault: error.error };
  if (error instanceof ForeignError) return { kind: "foreign", said: error.said, line: error.line, column: error.column, code: error.code };
  if (error instanceof RangeError) return { kind: "memory", said: { key: "This document is too large or too deeply nested for the browser to process." } };
  // A fault of the app. What the browser says about it helps nobody but its makers.
  return { kind: "other", said: { key: "Something went wrong." } };
}

/** A text in another notation as JSON, and what could not be carried over exactly. */
export interface FromForeign {
  text: string;
  notes: Note[];
}

/** Call a method of a session by its name. */
export function perform(session: Session, name: Ask, input: readonly unknown[]): unknown {
  const method = session[name] as unknown as (...input: readonly unknown[]) => unknown;
  return method.apply(session, input as unknown[]);
}

export type Order =
  | { id: number; do: "ask"; doc: string; name: Ask; input: readonly unknown[] }
  | { id: number; do: "forget"; doc: string }
  | { id: number; do: "sample"; doc: string; megabytes: number; version: number }
  | { id: number; do: "yaml"; text: string }
  | { id: number; do: "csv"; text: string; options: CsvReading };
export type Reply = { id: number; ok: true; result: unknown } | { id: number; ok: false; trouble: Trouble };

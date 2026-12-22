import { ARRAY, TEXT, scan } from "./scan";

/** What somebody typed into a cell, as JSON. Like in a spreadsheet, a number is a number and true is true; anything else is text. */
export function typedValue(typed: string): string {
  const text = typed.trim();
  if (/^(?:-?\d|true$|false$|null$)/.test(text)) {
    const doc = scan(text);
    if (doc.length === 1 && !doc.faults.length) return text;
  }
  return JSON.stringify(typed);
}

/**
 * What somebody typed over a value in the tree or the table. JSON in brackets or quotes is taken as it is.
 * A text that looks like a number, such as a postcode, stays a text when only its digits change.
 */
export function typedOver(typed: string, before: { kind: number; words: string | null } | null): string {
  const text = typed.trim();
  if (/^["{[]/.test(text)) {
    const doc = scan(text);
    if (!doc.faults.length && doc.length && (doc.kind[0] <= ARRAY || doc.kind[0] === TEXT)) return text;
  }
  const value = typedValue(typed);
  if (before?.kind === TEXT && before.words !== null && value[0] !== '"' && typedValue(before.words)[0] !== '"') return JSON.stringify(typed);
  return value;
}

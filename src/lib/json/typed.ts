import { scan } from "./scan";

/** What somebody typed into a cell, as JSON. Like in a spreadsheet, a number is a number and true is true; anything else is text. */
export function typedValue(typed: string): string {
  const text = typed.trim();
  if (/^(?:-?\d|true$|false$|null$)/.test(text)) {
    const doc = scan(text);
    if (doc.length === 1 && !doc.faults.length) return text;
  }
  return JSON.stringify(typed);
}

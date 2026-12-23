import { ARRAY, TEXT, scan } from "./scan";

/**
 * What was typed into a field, put into the text it started from. A field shows every line break as \n, so only the
 * part that somebody changed is taken over: the rest keeps the breaks it had.
 */
export function woven(before: string, typed: string): string {
  if (!before.includes("\r")) return typed;
  const shown = before.replace(/\r\n?/g, "\n");
  if (typed === shown) return before;
  let head = 0;
  while (head < shown.length && head < typed.length && shown[head] === typed[head]) head++;
  let tail = 0;
  while (tail < shown.length - head && tail < typed.length - head && shown[shown.length - 1 - tail] === typed[typed.length - 1 - tail]) tail++;
  /** Where a place of the shown text is in the one before. */
  const at = (place: number) => {
    let offset = 0;
    for (let k = 0; k < place; k++) offset += before[offset] === "\r" && before[offset + 1] === "\n" ? 2 : 1;
    return offset;
  };
  const between = typed.slice(head, typed.length - tail);
  const windows = !/(?:^|[^\r])\n|\r(?!\n)/.test(before);
  return before.slice(0, at(head)) + (windows ? between.replaceAll("\n", "\r\n") : between) + before.slice(at(shown.length - tail));
}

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

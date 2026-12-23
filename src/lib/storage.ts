import { fromClassic } from "../kit/classic";
import { asideOf } from "../kit/keep";
import { removeKeys } from "../kit/store";

/** Names under which this browser keeps the work in progress. "earlier" is the document before the one that is open. */
export const DRAFTS = { document: "jsonlens-document", earlier: "jsonlens-earlier", compare: "jsonlens-compare", convert: "jsonlens-convert", schema: "jsonlens-schema", handover: "jsonlens-handover" } as const;

/**
 * What the classic design of this app keeps at the same address. It belongs to that design: this one reads it, and
 * never changes, moves or deletes it. Only "Clear saved work" on the privacy page takes everything away.
 */
const CLASSIC = { document: "jsonlens:doc", remember: "jsonlens:remember" } as const;

/** The document that is open in the classic design. Null as well when that design was told not to remember any. */
export function classicDocument(): string | null {
  try {
    const text = localStorage.getItem(CLASSIC.remember) === "0" ? null : localStorage.getItem(CLASSIC.document);
    return text?.trim() ? text : null;
  } catch {
    return null;
  }
}

/** This version of the classic document is known here: it is not offered again. Null forgets which one it was. */
export const knowClassic = (text: string | null) => fromClassic("document", text === null ? [] : [text], String).taken();

/** Delete everything that this design kept of somebody's documents, also from a second tab. Preferences stay. */
export const clearOwnWork = () => removeKeys(Object.values(DRAFTS).flatMap((name) => [name, asideOf(name)]));

/** Delete every document that this browser keeps, in both designs. */
export async function clearSavedWork(): Promise<void> {
  localStorage.removeItem(CLASSIC.document);
  knowClassic(null);
  await clearOwnWork();
}

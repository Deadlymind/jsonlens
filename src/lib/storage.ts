import { asideOf } from "../kit/keep";
import { removeKeys } from "../kit/store";

/** Names under which this browser keeps the work in progress. "earlier" is the document before the one that is open. */
export const DRAFTS = { document: "jsonlens-document", earlier: "jsonlens-earlier", compare: "jsonlens-compare", convert: "jsonlens-convert", schema: "jsonlens-schema", handover: "jsonlens-handover" } as const;

/** Where the versions before this one kept a document. */
export const OLD_DOCUMENT = "jsonlens:doc";

/** Delete everything that was kept of somebody's documents, also from a second tab. Preferences stay. */
export async function clearSavedWork(): Promise<void> {
  localStorage.removeItem(OLD_DOCUMENT);
  await removeKeys(Object.values(DRAFTS).flatMap((name) => [name, asideOf(name)]));
}

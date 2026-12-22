import { useSyncExternalStore } from "react";
import type { DocState, JsonDocument } from "./document";
import { preferences, type Preferences } from "./preferences";

/** What is known about the open document right now. */
export const useDocument = (doc: JsonDocument): DocState => useSyncExternalStore(doc.subscribe, doc.snapshot, doc.snapshot);

export const usePreferences = (): Preferences => useSyncExternalStore(preferences.listen, preferences.now, preferences.atFirst);

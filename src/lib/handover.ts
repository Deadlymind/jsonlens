import type { Hint } from "./json/session";
import type { PathSegment } from "./json/paths";
import { readKey, removeKey, writeKey } from "../kit/store";
import { DRAFTS } from "./storage";

/** A document on its way from the map on the home page to the viewer. */
export interface Handover {
  text: string;
  name: string;
  hint: Hint;
  path: PathSegment[];
}

const KEY = DRAFTS.handover;
let waiting: Handover | null = null;

/** Kept in memory for the next page, and in the storage of this device in case that page is loaded afresh. */
export function handOver(what: Handover): void {
  waiting = what;
  writeKey(KEY, what).catch(() => undefined);
}

export async function takeOver(): Promise<Handover | null> {
  const taken = waiting ?? (await readKey<Handover>(KEY).catch(() => undefined)) ?? null;
  waiting = null;
  removeKey(KEY).catch(() => undefined);
  return taken;
}

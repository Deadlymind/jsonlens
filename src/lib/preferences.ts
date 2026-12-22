import type { Indent } from "./json/write";

/** Choices about the viewer that outlive a visit. Nothing of a document is in here. */
export interface Preferences {
  indent: Exclude<Indent, "min">;
  wrap: boolean;
  /** Keep the work in progress in this browser. */
  remember: boolean;
  /** The round lens on the map of the viewer. */
  lens: boolean;
  /** Where the two edges between text, tree and map are, as shares of the width. */
  cuts: readonly [number, number];
}

const KEY = "jsonlens-view";
const DEFAULTS: Preferences = { indent: "2", wrap: false, remember: true, lens: true, cuts: [0.3, 0.57] };
const INDENTS: readonly unknown[] = ["2", "4", "tab", "fit"] satisfies Preferences["indent"][];

/** Only what looks right is taken over: the storage may hold anything. On a narrow screen long lines wrap from the start. */
export function readPreferences(kept: string | null, old: (key: string) => string | null, narrow = false): Preferences {
  const out = { ...DEFAULTS, wrap: narrow };
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = kept ? JSON.parse(kept) : { indent: old("jsonlens:indent"), remember: old("jsonlens:remember") !== "0" };
    if (typeof value === "object" && value !== null) saved = value as Record<string, unknown>;
  } catch {
    // Something else was written there.
  }
  if (INDENTS.includes(saved.indent)) out.indent = saved.indent as Preferences["indent"];
  for (const name of ["wrap", "remember", "lens"] as const) if (typeof saved[name] === "boolean") out[name] = saved[name];
  const { cuts } = saved;
  if (Array.isArray(cuts) && cuts.length === 2 && cuts.every((cut) => typeof cut === "number" && cut >= 0.05 && cut <= 0.95) && cuts[1] - cuts[0] >= 0.05) out.cuts = [cuts[0], cuts[1]];
  return out;
}

let current: Preferences | null = null;
const listeners = new Set<() => void>();

function now(): Preferences {
  if (current) return current;
  try {
    current = readPreferences(localStorage.getItem(KEY), (key) => localStorage.getItem(key), matchMedia("(max-width: 759px)").matches);
  } catch {
    current = DEFAULTS;
  }
  return current;
}

export function setPreferences(change: Partial<Preferences>): void {
  current = { ...now(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // It then holds for this visit only.
  }
  for (const listener of listeners) listener();
}

/** The parts a component needs to follow the choices. */
export const preferences = {
  now,
  /** The first picture is drawn before anybody knows what was chosen. */
  atFirst: () => DEFAULTS,
  listen: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

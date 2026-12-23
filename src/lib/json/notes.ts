/**
 * What the other notation has no word for. A conversion that cannot carry something over exactly as it was notes it
 * here, so that nobody has to find out later. Every kind is one sentence in words.ts.
 */
export type NoteKind =
  // into any notation of rows
  | "rows"
  | "beside"
  | "oneRow"
  // into YAML
  | "doubled"
  // into CSV
  | "missing"
  | "noNames"
  | "single"
  | "names"
  | "looksLike"
  | "together"
  // out of YAML
  | "documents"
  | "comments"
  | "repeats"
  | "numbers"
  | "noNumbers"
  | "tags"
  | "bigNames"
  | "twins"
  // out of CSV
  | "renamed"
  | "long"
  | "clash"
  | "tail";

export interface Note {
  kind: NoteKind;
  /** How often it happened. */
  count: number;
  /** The first one, as it was and as it is now. */
  was: string;
  now: string;
}

const MOST = 40;
/** The beginning of a long word, never half of a letter. */
const short = (text: string) => (text.length > MOST ? `${text.slice(0, MOST).replace(/[\uD800-\uDBFF]$/, "")}…` : text);

/** Collects notes while a conversion runs: one for each kind, with its first example. */
export class Notes {
  private found = new Map<NoteKind, Note>();

  add(kind: NoteKind, was = "", now = "", count = 1): void {
    const known = this.found.get(kind);
    if (known) known.count += count;
    else this.found.set(kind, { kind, count, was: short(was), now: short(now) });
  }

  get list(): Note[] {
    return [...this.found.values()];
  }
}

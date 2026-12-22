/** Replace the characters `from` up to `to` with `insert`. Offsets belong to the text before the change. */
export interface Patch {
  from: number;
  to: number;
  insert: string;
}

/** Apply patches that are in order and do not overlap. */
export function applyPatches(text: string, patches: readonly Patch[]): string {
  if (patches.length === 1) {
    const [{ from, to, insert }] = patches;
    return text.slice(0, from) + insert + text.slice(to);
  }
  const parts: string[] = [];
  let at = 0;
  for (const { from, to, insert } of patches) {
    parts.push(text.slice(at, from), insert);
    at = to;
  }
  parts.push(text.slice(at));
  return parts.join("");
}

/** The patches that turn the changed text back into `text`. */
export function invertPatches(text: string, patches: readonly Patch[]): Patch[] {
  let shift = 0;
  return patches.map(({ from, to, insert }) => {
    const start = from + shift;
    shift += insert.length - (to - from);
    return { from: start, to: start + insert.length, insert: text.slice(from, to) };
  });
}

/** Where a character ends up, or -1 when it was replaced. An insertion exactly there pushes it along. */
export function mapOffset(patches: readonly Patch[], offset: number): number {
  let shift = 0;
  for (const { from, to, insert } of patches) {
    if (from > offset) break;
    if (offset < to) return -1;
    shift += insert.length - (to - from);
  }
  return offset + shift;
}

/** The smallest single patch between two texts, or null when they are the same. For text that was changed as a whole. */
export function patchBetween(before: string, after: string): Patch | null {
  if (before === after) return null;
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before.charCodeAt(head) === after.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < most - head && before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)) tail++;
  // Never cut a surrogate pair in two.
  if (head > 0 && before.charCodeAt(head - 1) >= 0xd800 && before.charCodeAt(head - 1) <= 0xdbff) head--;
  if (tail > 0 && before.charCodeAt(before.length - tail) >= 0xdc00 && before.charCodeAt(before.length - tail) <= 0xdfff) tail--;
  return { from: head, to: before.length - tail, insert: after.slice(head, after.length - tail) };
}

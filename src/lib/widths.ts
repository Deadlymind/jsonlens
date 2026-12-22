/** A column gets no wider than this while others still have to be seen. */
export const WIDEST = 300;
const NARROWEST = 88;

/**
 * Widths for the columns of a table. Each wants to show all of its longest cell. A column that wants more than
 * its share is cut, unless there is room left: then the ones that need the least extra get it first.
 */
export function columnWidths(wants: readonly number[], room: number): number[] {
  const widths = wants.map((want) => Math.round(Math.min(WIDEST, Math.max(NARROWEST, want))));
  let left = room - widths.reduce((sum, width) => sum + width, 0);
  const cut = wants.map((_, k) => k).filter((k) => wants[k] > WIDEST).sort((a, b) => wants[a] - wants[b]);
  for (const k of cut) {
    if (left <= 0) break;
    const more = Math.min(Math.round(wants[k]) - widths[k], left);
    widths[k] += more;
    left -= more;
  }
  return widths;
}

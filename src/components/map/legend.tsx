import type { Mix } from "@/lib/json/treemap";
import { shareLabel, sizeLabel } from "@/lib/words";
import { TONES } from "./layers";

const NAMES = { text: "Text", number: "Numbers", bool: "True or false", none: "Null" };

const WIDEST = 40;

/** A square of a round number of bytes, as large as it is on the map. Null when even one byte is larger than the legend. */
function squareOf(scale: number): { bytes: number; side: number } | null {
  if (!(scale > 0) || Math.sqrt(scale) > WIDEST) return null;
  let bytes = 1;
  while (bytes < 1e9 && Math.sqrt(bytes * 10 * scale) <= WIDEST) bytes *= 10;
  return { bytes, side: Math.sqrt(bytes * scale) };
}

/** What the colours mean, how much there is of each, and how large a block of a few bytes is. */
export function Legend({ mix, scale }: { mix: Mix; scale: number }) {
  const square = squareOf(scale);
  return (
    <ul className="legend">
      {TONES.map((tone, k) =>
        mix[k] > 0 ? (
          <li key={tone}>
            <i className={`swatch b-${tone}`} aria-hidden="true" />
            <span>{NAMES[tone]}</span> <span translate="no">{shareLabel(mix[k])}</span>
          </li>
        ) : null,
      )}
      {square ? (
        <li>
          <i className="measure" aria-hidden="true" style={{ width: square.side, height: square.side }} />
          <span translate="no">{sizeLabel(square.bytes)}</span>
        </li>
      ) : null}
    </ul>
  );
}

import { TONES } from "@/components/map/layers";
import { shareLabel, sizeLabel } from "@/lib/words";

const NAMES = { text: "Text", number: "Numbers", bool: "True or false", none: "Null" };

/** A square of a round number of bytes, as large as it is on the map. */
function squareOf(scale: number): { bytes: number; side: number } {
  let bytes = 1;
  while (bytes < 1e9 && Math.sqrt(bytes * 10 * scale) <= 46) bytes *= 10;
  return { bytes, side: Math.sqrt(bytes * scale) };
}

/** What the colours mean, how much there is of each, and how large a block of a few bytes is. */
export function Legend({ mix, scale }: { mix: readonly [number, number, number, number]; scale: number }) {
  const square = scale > 0 ? squareOf(scale) : null;
  return (
    <ul className="legend">
      {TONES.map((tone, k) => (
        <li key={tone} className={mix[k] > 0 ? undefined : "none"}>
          <i className={`swatch b-${tone}`} aria-hidden="true" />
          <span>{NAMES[tone]}</span> <span translate="no">{shareLabel(mix[k])}</span>
        </li>
      ))}
      {square ? (
        <li>
          <i className="measure" aria-hidden="true" style={{ width: square.side, height: square.side }} />
          <span translate="no">{sizeLabel(square.bytes)}</span>
        </li>
      ) : null}
    </ul>
  );
}

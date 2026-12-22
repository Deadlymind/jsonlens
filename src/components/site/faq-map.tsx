import type { CSSProperties } from "react";
import { faqs } from "@/lib/faq";
import { squarify, type Rect } from "@/lib/json/treemap";
import { placed } from "@/components/map/map-sheet";
import { OpenPageData } from "./open-page-data";

/** The sizes that the map is laid out for. The style sheet shows the one that fits. */
const SHEETS = { wide: { w: 1200, h: 340 }, middle: { w: 980, h: 420 }, small: { w: 640, h: 600 } };

/** Every question gets a block for its bytes. The large ones are laid out first, that keeps all of them close to square. */
function layOut(weights: readonly number[], { w, h }: { w: number; h: number }): CSSProperties[] {
  const order = weights.map((_, k) => k).sort((a, b) => weights[b] - weights[a]);
  const places = squarify(order.map((k) => weights[k]), { x: 0, y: 0, w, h });
  const out: CSSProperties[] = [];
  order.forEach((k, at) => {
    const place: Rect = places[at];
    out[k] = placed(place, w, h);
  });
  return out;
}

/** The questions as a map of what this page tells search engines. It is the list of contents, too. */
export function FaqMap({ entries }: { entries: readonly object[] }) {
  const weights = entries.map((entry) => JSON.stringify(entry).length);
  return (
    <div className="faq-map">
      <nav aria-label="Questions on this page">
        {Object.entries(SHEETS).map(([name, size]) => {
          const places = layOut(weights, size);
          return (
            <ol key={name} className={`faq-${name}`}>
              {faqs.map(({ id, q }, k) => (
                <li key={id} style={places[k]}>
                  <a href={`#${id}`}>{q}</a>
                </li>
              ))}
            </ol>
          );
        })}
      </nav>
      <p>
        <span>This page is also JSON, for search engines. Here it is drawn to scale: the longer an answer, the larger its block.</span> <OpenPageData />
      </p>
    </div>
  );
}

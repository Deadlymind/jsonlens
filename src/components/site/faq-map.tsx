import type { CSSProperties } from "react";
import { faqs } from "@/lib/faq";
import { squarify, type Rect } from "@/lib/json/treemap";
import { placed } from "@/components/map/map-sheet";
import { OpenPageData } from "./open-page-data";

/** The shapes that the map is laid out for. They are stretched to about twice their width, so that the blocks are wide enough for long words. */
const SHEETS = { wide: { w: 740, h: 400 }, middle: { w: 580, h: 400 }, small: { w: 310, h: 400 } };

/** Every question gets a block for its bytes. The large ones are laid out first, that keeps all of them in a good shape. */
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
                  <a href={`#${id}`}>
                    <span>{q}</span>
                  </a>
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

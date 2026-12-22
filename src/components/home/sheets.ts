import { nodeAtPath, pathOf, scan } from "../../lib/json/scan";
import type { Peek } from "../../lib/json/session";
import { blockOf, layoutMap, mixOf, wholePlace, type MapLayout } from "../../lib/json/treemap";
import { excerpt } from "../../lib/json/write";
import { ferry } from "../../lib/samples";
import { centreOf, cutSheet, park, peekOf, type Corner, type Point } from "../map/sheet";

export type SheetName = "wide" | "middle" | "phone";

interface Sheet {
  width: number;
  height: number;
  /** The part that belongs to the headline. */
  corner: Corner | null;
  /** How wide the lens is on it. The same sizes as in home.css. */
  lens: number;
  smallest: number;
}

/**
 * The sheets the first map is drawn on, before anybody knows the size of the window.
 * They are stretched to fit: a treemap keeps its proportions when it is stretched.
 * On the wide one the map flows around the headline.
 */
export const SHEETS: Record<SheetName, Sheet> = {
  wide: { width: 1440, height: 776, corner: { w: 600, h: 424 }, lens: 338, smallest: 150 },
  middle: { width: 820, height: 640, corner: null, lens: 330, smallest: 230 },
  phone: { width: 390, height: 560, corner: null, lens: 270, smallest: 130 },
};
export const sheetNames = Object.keys(SHEETS) as SheetName[];

/** The free corner of a sheet when the sheet has this size. */
export function cornerOn(name: SheetName, width: number, height: number): Corner | null {
  const { corner, width: w, height: h } = SHEETS[name];
  return corner ? { w: (corner.w * width) / w, h: (corner.h * height) / h } : null;
}

/** Where the lens rests: something worth reading that leaves the headline and the puffin alone. */
export const REST = ["lostProperty", 1];

export interface FirstSheet {
  layout: MapLayout;
  /** The block under the lens and the place of the lens, in shares of the sheet. */
  block: number;
  rest: Point;
}

/** The ferry company on the three sheets, and what the lens shows first. The same on the server and in the browser. */
export const first = (() => {
  const doc = scan(ferry());
  const node = nodeAtPath(doc, REST);
  const draw = (name: SheetName): FirstSheet => {
    const { width, height, smallest, lens } = SHEETS[name];
    const layout = layoutMap(doc, wholePlace(doc), width, height, { smallest, areas: cutSheet(width, height, 1, SHEETS[name].corner).areas });
    const block = blockOf(doc, layout.blocks, node);
    const place = park(centreOf(layout.blocks[block]), lens / 2, width, height, SHEETS[name].corner);
    return { layout, block, rest: { x: place.x / width, y: place.y / height } };
  };
  const peek: Peek = {
    ...excerpt(doc, node, peekOf(doc.kind[node])),
    node,
    from: 0,
    to: 0,
    path: pathOf(doc, node),
    kind: doc.kind[node],
    bytes: doc.bytes[node],
    count: doc.count[node],
    share: doc.bytes[node] / doc.bytes[0],
    picture: null,
  };
  return { doc, sheets: { wide: draw("wide"), middle: draw("middle"), phone: draw("phone") } satisfies Record<SheetName, FirstSheet>, peek, mix: mixOf(doc, 0, doc.length), values: doc.length, bytes: doc.bytes[0] };
})();

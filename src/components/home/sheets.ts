import { nodeAtPath, pathOf, scan } from "../../lib/json/scan";
import type { Peek } from "../../lib/json/session";
import { blockOf, layoutMap, mixOf, wholePlace, type MapLayout, type Rect } from "../../lib/json/treemap";
import { excerpt } from "../../lib/json/write";
import { ferry } from "../../lib/samples";

export type SheetName = "wide" | "middle" | "phone";

interface Sheet {
  width: number;
  height: number;
  /** The part at the start of the top edge that belongs to the headline. */
  corner: { w: number; h: number } | null;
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

export interface Cut {
  areas: Rect[];
  /** Where the readable part ends: across at this height, or down at this distance from the start. */
  crack: { across: boolean; at: number; from: number } | null;
}

/** The part of a sheet that the map may use when only a share of the document could be read. */
export function cutSheet(name: SheetName, width: number, height: number, share: number): Cut {
  const { corner, width: w, height: h } = SHEETS[name];
  if (!corner) {
    const at = height * share;
    return { areas: at > 4 ? [{ x: 0, y: 0, w: width, h: at }] : [], crack: share < 1 ? { across: true, at, from: 0 } : null };
  }
  const x = (corner.w / w) * width;
  const y = (corner.h / h) * height;
  if (share >= 1) return { areas: [{ x, y: 0, w: width - x, h: y }, { x: 0, y, w: width, h: height - y }], crack: null };
  const wanted = (width * height - x * y) * share;
  const below = x * (height - y);
  const at = wanted <= below ? wanted / (height - y) : (wanted + x * y) / height;
  const areas: Rect[] = [];
  if (at > x + 12) areas.push({ x, y: 0, w: at - x, h: y });
  if (at > 4) areas.push({ x: 0, y, w: at, h: height - y });
  return { areas, crack: { across: false, at, from: at > x ? 0 : y } };
}

export interface Point {
  x: number;
  y: number;
}

/** The closest place for the lens where it stays on the map and off the headline. */
export function park(at: Point, radius: number, width: number, height: number, name: SheetName): Point {
  let { x, y } = at;
  const { corner, width: w, height: h } = SHEETS[name];
  if (corner) {
    const nearX = Math.min(x, (corner.w / w) * width);
    const nearY = Math.min(y, (corner.h / h) * height);
    const far = Math.hypot(x - nearX, y - nearY);
    if (far > 0 && far < radius) {
      x = nearX + ((x - nearX) / far) * radius;
      y = nearY + ((y - nearY) / far) * radius;
    }
  }
  const keep = (value: number, most: number) => (most <= 2 * radius ? most / 2 : Math.min(Math.max(value, radius), most - radius));
  return { x: keep(x, width), y: keep(y, height) };
}

export const centreOf = (rect: Rect): Point => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });

/** How much the lens shows. */
export const PEEK = { lines: 10, width: 34, clip: 220 };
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
    const layout = layoutMap(doc, wholePlace(doc), width, height, { smallest, areas: cutSheet(name, width, height, 1).areas });
    const block = blockOf(doc, layout.blocks, node);
    const place = park(centreOf(layout.blocks[block]), lens / 2, width, height, name);
    return { layout, block, rest: { x: place.x / width, y: place.y / height } };
  };
  const peek: Peek = {
    ...excerpt(doc, node, { ...PEEK, name: true }),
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

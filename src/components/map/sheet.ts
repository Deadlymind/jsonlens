import { TEXT } from "../../lib/json/scan";
import type { Rect } from "../../lib/json/treemap";

export interface Point {
  x: number;
  y: number;
}

/** The part at the start of the top edge that a map leaves free, for a headline. */
export interface Corner {
  w: number;
  h: number;
}

export interface Cut {
  areas: Rect[];
  /** Where the readable part ends: across at this height, or down at this distance from the start. */
  crack: { across: boolean; at: number; from: number } | null;
}

/** The part of a sheet that the map may use when only a share of the document could be read. */
export function cutSheet(width: number, height: number, share: number, corner: Corner | null = null): Cut {
  if (!corner) {
    const at = height * share;
    return { areas: at > 4 ? [{ x: 0, y: 0, w: width, h: at }] : [], crack: share < 1 ? { across: true, at, from: 0 } : null };
  }
  const { w: x, h: y } = corner;
  if (share >= 1) return { areas: [{ x, y: 0, w: width - x, h: y }, { x: 0, y, w: width, h: height - y }], crack: null };
  const wanted = (width * height - x * y) * share;
  const below = x * (height - y);
  const at = wanted <= below ? wanted / (height - y) : (wanted + x * y) / height;
  const areas: Rect[] = [];
  if (at > x + 12) areas.push({ x, y: 0, w: at - x, h: y });
  if (at > 4) areas.push({ x: 0, y, w: at, h: height - y });
  return { areas, crack: { across: false, at, from: at > x ? 0 : y } };
}

/** The closest place for the lens where it stays on the map and off the corner. */
export function park(at: Point, radius: number, width: number, height: number, corner: Corner | null = null): Point {
  let { x, y } = at;
  if (corner) {
    const nearX = Math.min(x, corner.w);
    const nearY = Math.min(y, corner.h);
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

/** How much to ask for of what is under the lens. Texts inside of something are cut earlier than a text of its own. */
export const peekOf = (kind: number) => ({ lines: 9, width: 28, clip: kind === TEXT ? 320 : 56 });

import type { JsonDocument } from "@/lib/document";
import type { JsonError } from "@/lib/json/scan";
import { nameBlocks } from "@/lib/json/labels";
import type { Block, MapLayout, Mix } from "@/lib/json/treemap";
import type { Seen } from "@/components/map/lens";
import { centreOf, cutSheet, peekOf, type Cut, type Point } from "@/components/map/sheet";
import { cornerOn, first, SHEETS, sheetNames, type SheetName } from "./sheets";

/** Everything the map on the home page shows of one document. */
export interface Scene {
  sheet: SheetName;
  layout: MapLayout;
  mix: Mix;
  values: number;
  bytes: number;
  /** How much of the text could be read. */
  read: number;
  /** Milliseconds it took to read. */
  time: number;
  crack: Cut["crack"];
  fault: JsonError | null;
  /** The characters behind the crack. */
  unread: string;
  /** Where the lens rests, in pixels of the layout, and what it shows there. Block -1 is the crack. */
  rest: { at: Point; block: number; seen: Seen };
}

export const firstScenes = Object.fromEntries(
  sheetNames.map((name): [SheetName, Scene] => {
    const { layout, block } = first.sheets[name];
    const { mix, values, bytes, peek } = first;
    return [name, { sheet: name, layout, mix, values, bytes, read: 1, time: 0, crack: null, fault: null, unread: "", rest: { at: centreOf(layout.blocks[block]), block, seen: { kind: "value", peek } } }];
  }),
) as Record<SheetName, Scene>;

/** The first map again, with the words that fit now that the size of the window is known. */
export function fitWords(scene: Scene, width: number, height: number): Scene {
  const { layout } = scene;
  const sx = width / layout.width;
  const sy = height / layout.height;
  if (Math.abs(sx - 1) < 0.04 && Math.abs(sy - 1) < 0.04) return scene;
  const blocks = layout.blocks.map((block) => ({ ...block }));
  nameBlocks(first.doc, blocks, sx, sy);
  return { ...scene, layout: { ...layout, blocks } };
}

/** Something large to rest on when a new map appears. */
function landmark(blocks: readonly Block[]): number {
  let best = -1;
  blocks.forEach((block, k) => {
    if (!block.open && (best < 0 || block.w * block.h > blocks[best].w * blocks[best].h)) best = k;
  });
  return best;
}

/** Draw the open document for a sheet of this size. Null when it changed in the meantime. */
export async function paintScene(doc: JsonDocument, sheet: SheetName, width: number, height: number): Promise<Scene | null> {
  await doc.settled();
  const { summary, version } = doc.snapshot();
  if (!summary) return null;
  const share = summary.faultCount ? summary.read / Math.max(1, summary.length) : 1;
  const { areas, crack } = cutSheet(width, height, share, cornerOn(sheet, width, height));
  const room = areas.reduce((sum, area) => sum + area.w * area.h, 0);
  // At most some 1,200 blocks, so that even a document of many megabytes is drawn at once.
  const layout = await doc.engine.ask("map", { place: null, width, height, options: { areas, smallest: Math.max(SHEETS[sheet].smallest, room / 1200) } });
  const fault = summary.faults[0] ?? null;
  let rest: Scene["rest"];
  if (crack && fault) {
    const around = await doc.engine.ask("around", { offset: fault.offset, before: 2, after: 2, clip: 40 });
    rest = { at: crack.across ? { x: width / 2, y: crack.at } : { x: crack.at, y: (crack.from + height) / 2 }, block: -1, seen: { kind: "fault", around } };
  } else {
    const block = landmark(layout.blocks);
    if (block < 0) return null;
    const { node, from, to, kind } = layout.blocks[block];
    rest = { at: centreOf(layout.blocks[block]), block, seen: { kind: "value", peek: await doc.engine.ask("peek", { node, from, to, ...peekOf(kind) }) } };
  }
  if (doc.snapshot().version !== version) return null;
  return { sheet, layout, mix: layout.mix, values: summary.values, bytes: summary.size, read: share, time: summary.time, crack, fault, unread: crack && fault ? doc.text.slice(fault.offset, fault.offset + 9000) : "", rest };
}

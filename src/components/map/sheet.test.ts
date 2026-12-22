import { describe, expect, it } from "vitest";
import { first } from "../home/sheets";
import { layersOf, slicesOf } from "./layers";
import { cutSheet, park } from "./sheet";

const areaOf = (areas: { w: number; h: number }[]) => areas.reduce((sum, { w, h }) => sum + w * h, 0);
const corner = { w: 600, h: 424 };

describe("a sheet with a map on it", () => {
  it("cuts off exactly the share that could not be read", () => {
    for (const free of [corner, null])
      for (const [width, height] of [[1440, 776], [1100, 700]]) {
        const all = areaOf(cutSheet(width, height, 1, free).areas);
        for (const share of [0.1, 0.4, 0.75]) {
          const { areas, crack } = cutSheet(width, height, share, free);
          expect(Math.abs(areaOf(areas) / all - share)).toBeLessThan(0.02);
          expect(crack).not.toBe(null);
        }
        expect(cutSheet(width, height, 0, free).areas).toEqual([]);
        expect(cutSheet(width, height, 1, free).crack).toBe(null);
      }
  });
  it("keeps the lens on the map and off the corner", () => {
    for (let x = 0; x <= 1440; x += 90)
      for (let y = 0; y <= 776; y += 97) {
        if (x < 600 && y < 424) continue;
        const at = park({ x, y }, 169, 1440, 776, corner);
        expect(at.x >= 169 && at.x <= 1440 - 169 && at.y >= 169 && at.y <= 776 - 169).toBe(true);
        // As far away from the corner as the lens is wide, but for a few pixels where the map is narrow.
        expect(Math.hypot(at.x - Math.min(at.x, 600), at.y - Math.min(at.y, 424))).toBeGreaterThan(150);
      }
    expect(park({ x: 900, y: 300 }, 169, 1440, 776, corner)).toEqual({ x: 900, y: 300 });
    expect(park({ x: 3, y: 300 }, 100, 180, 900)).toEqual({ x: 90, y: 300 });
  });
});

describe("drawing blocks", () => {
  it("makes one path for each colour, containers first", () => {
    const layers = layersOf(first.sheets.wide.layout.blocks);
    expect(layers.length).toBeLessThan(20);
    expect(layers[0].name).toBe("deep-1");
    expect(layers.reduce((sum, { d }) => sum + d.split("M").length - 1, 0)).toBe(first.sheets.wide.layout.blocks.length);
  });
  it("shares out a block that was not opened", () => {
    expect(slicesOf({ x: 10, y: 0, w: 100, h: 20, mix: [0.5, 0.25, 0, 0.25] })).toEqual([
      { tone: "text", x: 10, y: 0, w: 50, h: 20 },
      { tone: "number", x: 60, y: 0, w: 25, h: 20 },
      { tone: "none", x: 85, y: 0, w: 25, h: 20 },
    ]);
    expect(slicesOf({ x: 0, y: 0, w: 10, h: 40, mix: [0, 0, 1, 0] })).toEqual([{ tone: "bool", x: 0, y: 0, w: 10, h: 40 }]);
  });
});

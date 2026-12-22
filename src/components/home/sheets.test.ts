import { describe, expect, it } from "vitest";
import { cutSheet, first, park, SHEETS, sheetNames } from "./sheets";
import { layersOf, slicesOf } from "../map/layers";

const areaOf = (areas: { w: number; h: number }[]) => areas.reduce((sum, { w, h }) => sum + w * h, 0);

describe("the sheets of the home page", () => {
  it("draws the same document on each of them", () => {
    for (const name of sheetNames) {
      const { layout, block, rest } = first.sheets[name];
      expect(layout.blocks[block].node).toBe(first.peek.node);
      expect(layout.blocks.length).toBeGreaterThan(300);
      expect(rest.x > 0 && rest.x < 1 && rest.y > 0 && rest.y < 1).toBe(true);
    }
  });
  it("leaves the corner of the headline free", () => {
    const { corner } = SHEETS.wide;
    for (const { x, y } of first.sheets.wide.layout.blocks) expect(x >= (corner?.w ?? 0) - 0.01 || y >= (corner?.h ?? 0) - 0.01).toBe(true);
  });
  it("cuts off exactly the share that could not be read", () => {
    for (const name of sheetNames)
      for (const [width, height] of [[1440, 776], [1100, 700], [390, 560]]) {
        const all = areaOf(cutSheet(name, width, height, 1).areas);
        for (const share of [0.1, 0.4, 0.75]) {
          const { areas, crack } = cutSheet(name, width, height, share);
          expect(Math.abs(areaOf(areas) / all - share)).toBeLessThan(0.02);
          expect(crack).not.toBe(null);
        }
        expect(cutSheet(name, width, height, 0).areas).toEqual([]);
        expect(cutSheet(name, width, height, 1).crack).toBe(null);
      }
  });
  it("keeps the lens on the map and off the headline", () => {
    for (let x = 0; x <= 1440; x += 90)
      for (let y = 0; y <= 776; y += 97) {
        if (x < 600 && y < 424) continue;
        const at = park({ x, y }, 169, 1440, 776, "wide");
        expect(at.x >= 169 && at.x <= 1440 - 169 && at.y >= 169 && at.y <= 776 - 169).toBe(true);
        // As far away from the headline as the lens is wide, but for a few pixels where the map is narrow.
        expect(Math.hypot(at.x - Math.min(at.x, 600), at.y - Math.min(at.y, 424))).toBeGreaterThan(150);
      }
    expect(park({ x: 900, y: 300 }, 169, 1440, 776, "wide")).toEqual({ x: 900, y: 300 });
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

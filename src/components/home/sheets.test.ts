import { describe, expect, it } from "vitest";
import { cornerOn, first, SHEETS, sheetNames } from "./sheets";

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
  it("gives the headline the same share of every window", () => {
    expect(cornerOn("wide", 720, 388)).toEqual({ w: 300, h: 212 });
    expect(cornerOn("phone", 390, 560)).toBe(null);
  });
});

import { describe, expect, it } from "vitest";
import { eventLog } from "../samples";
import { titleOf } from "./labels";
import { nodeAtPath, scan } from "./scan";
import { GROUP, blockAt, blockOf, blockToward, layoutMap, mixOf, spanOf, squarify, wholePlace, type Block } from "./treemap";

const area = (block: { w: number; h: number }) => block.w * block.h;

const office = scan(
  JSON.stringify({
    name: "Puffin Line",
    logo: "A".repeat(2400),
    boats: Array.from({ length: 9 }, (_, k) => ({ id: k, name: `Boat ${k}`, seats: 40 + k, note: "Reverses better than it goes forward. ".repeat(1 + (k % 3)) })),
    tides: Array.from({ length: 80 }, (_, k) => Math.round(Math.sin(k) * 100) / 100),
    open: true,
    captain: null,
  }),
);

describe("squarify", () => {
  it("fills the area exactly and gives every weight its share", () => {
    const weights = [60, 60, 40, 30, 20, 10, 10, 5, 1];
    const rects = squarify(weights, { x: 10, y: 20, w: 600, h: 400 });
    const total = weights.reduce((a, b) => a + b);
    rects.forEach((rect, k) => {
      expect(area(rect) / 240_000).toBeCloseTo(weights[k] / total, 6);
      expect(rect.x).toBeGreaterThanOrEqual(9.999);
      expect(rect.y + rect.h).toBeLessThanOrEqual(420.001);
    });
    // Squarish: the example of the original paper stays below 1 to 3 except for the smallest.
    expect(Math.max(...rects.slice(0, 7).map((rect) => Math.max(rect.w / rect.h, rect.h / rect.w)))).toBeLessThan(3);
  });
});

describe("the map", () => {
  const map = layoutMap(office, wholePlace(office), 1200, 800);

  it("is to scale: every value has the same number of pixels per byte", () => {
    const shown = map.blocks.filter((block) => !block.open);
    expect(shown.length).toBeGreaterThan(100);
    for (const block of shown) expect(area(block) / (block.bytes * map.scale), `${block.name} ${block.bytes}`).toBeCloseTo(1, 1);
  });

  it("covers the sheet without overlaps", () => {
    const top = map.blocks.filter((block) => block.up < 0);
    expect(top.reduce((sum, block) => sum + area(block), 0)).toBeCloseTo(1200 * 800, 0);
    for (const block of map.blocks) {
      const around = map.blocks[block.up];
      if (!around) continue;
      expect(block.x).toBeGreaterThanOrEqual(around.x - 0.01);
      expect(block.y).toBeGreaterThanOrEqual(around.y + around.head - 0.01);
      expect(block.x + block.w).toBeLessThanOrEqual(around.x + around.w + 0.01);
      expect(block.y + block.h).toBeLessThanOrEqual(around.y + around.h + 0.01);
    }
  });

  it("keeps the runs of a long list in order, although the last one is what is left over", () => {
    const log = scan(JSON.stringify(Array.from({ length: 5030 }, (_, k) => ({ id: 1000 + k, open: true }))));
    const { blocks } = layoutMap(log, wholePlace(log), 900, 600);
    const runs = blocks.filter((block) => block.up < 0);
    expect(runs.map((block) => block.from)).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(runs.at(-1)).toMatchObject({ kind: GROUP, count: 30 });
  });

  it("names the items of a list by what people would call them", () => {
    expect(titleOf(office, nodeAtPath(office, ["boats", 3]))).toBe("Boat 3");
    expect(map.blocks.some((block) => block.name === "Boat 3")).toBe(true);
  });

  it("finds the block of a value, or the one it is hidden in", () => {
    const logo = nodeAtPath(office, ["logo"]);
    expect(map.blocks[blockOf(office, map.blocks, logo)].node).toBe(logo);
    const small = layoutMap(office, wholePlace(office), 60, 60);
    const hidden = small.blocks[blockOf(office, small.blocks, nodeAtPath(office, ["boats", 3, "note"]))];
    expect(["boats", ""].includes(hidden.name)).toBe(true);
    const inside = layoutMap(office, wholePlace(office, nodeAtPath(office, ["boats"])), 600, 400);
    expect(blockOf(office, inside.blocks, logo)).toBe(-1);
  });

  it("can be walked with the arrow keys, there and back", () => {
    const start = blockAt(map.blocks, 5, 5);
    let at = start;
    const seen = new Set<number>([at]);
    for (const way of ["right", "right", "down", "left", "up"] as const) {
      const next = blockToward(map.blocks, at, way);
      if (next >= 0) at = next;
      seen.add(at);
      expect(map.blocks[at].open).toBe(false);
    }
    expect(seen.size).toBeGreaterThan(2);
    expect(blockToward(map.blocks, start, "left")).toBe(-1);
  });

  it("flows around a corner that is kept free, at one scale", () => {
    const areas = [
      { x: 560, y: 0, w: 880, h: 800 },
      { x: 0, y: 440, w: 560, h: 360 },
    ];
    const around = layoutMap(office, wholePlace(office), 1440, 800, { areas });
    for (const block of around.blocks) expect(block.x < 559.9 && block.y < 439.9, block.name).toBe(false);
    for (const block of around.blocks.filter((one) => !one.open && one.bytes > 100)) {
      expect(Math.abs(area(block) / (block.bytes * around.scale) - 1), block.name).toBeLessThan(0.35);
    }
  });

  it("draws a single value and an empty list", () => {
    const one = scan('"hello"');
    expect(layoutMap(one, wholePlace(one), 100, 100).blocks.map((block) => block.text)).toEqual(["hello"]);
    const none = scan("[]");
    expect(layoutMap(none, wholePlace(none), 100, 100).blocks).toHaveLength(1);
    expect(layoutMap(scan(""), { node: 0, from: 0, to: 0 }, 100, 100).blocks).toHaveLength(0);
  });
});

describe("a run of items", () => {
  const doc = scan(JSON.stringify({ words: ["a", "b", 3, 4, [5, "c"], true, null], more: 1 }));
  const words = nodeAtPath(doc, ["words"]);
  const texts = (from: number, to: number) => {
    const [first, last] = spanOf(doc, { node: words, from, to });
    return Array.from({ length: last - first }, (_, k) => doc.text.slice(doc.start[first + k], doc.end[first + k]));
  };
  it("reaches from its first value to its last, with everything inside", () => {
    expect(texts(1, 3)).toEqual(['"b"', "3"]);
    expect(texts(4, 6)).toEqual(['[5,"c"]', "5", '"c"', "true"]);
    expect(texts(6, 7)).toEqual(["null"]);
    expect(spanOf(doc, wholePlace(doc, words))).toEqual([words, words + doc.size[words]]);
    expect(spanOf(doc, wholePlace(doc))).toEqual([0, doc.length]);
  });
  it("has shares of its own", () => {
    expect(mixOf(doc, ...spanOf(doc, { node: words, from: 0, to: 2 }))).toEqual([1, 0, 0, 0]);
    expect(mixOf(doc, ...spanOf(doc, { node: words, from: 2, to: 4 }))).toEqual([0, 1, 0, 0]);
    expect(mixOf(doc, ...spanOf(doc, { node: words, from: 6, to: 7 }))).toEqual([0, 0, 0, 1]);
    // Empty brackets hold nothing, not even null.
    for (const empty of ["{}", "[]", '{"a": {}, "b": [[], {}]}']) {
      const nothing = scan(empty);
      expect(mixOf(nothing, ...spanOf(nothing, wholePlace(nothing))), empty).toEqual([0, 0, 0, 0]);
    }
  });
});

describe("a large document", () => {
  const doc = scan(eventLog(4));
  const map = layoutMap(doc, wholePlace(doc), 1400, 860);
  it("is drawn in groups that open level by level", () => {
    const groups = map.blocks.filter((block) => block.kind === GROUP);
    expect(groups.length).toBeGreaterThan(20);
    expect(map.blocks.length).toBeLessThan(9000);
    const first = groups.find((block) => block.up >= 0 && map.blocks[block.up].name === "events") as Block;
    const inside = layoutMap(doc, { node: first.node, from: first.from, to: first.to }, 1400, 860);
    expect(inside.blocks.length).toBeGreaterThan(10);
    expect(inside.blocks.every((block) => block.kind !== GROUP || (block.from >= first.from && block.to <= first.to))).toBe(true);
  });
  it("still finds the block that hides a value", () => {
    const deep = nodeAtPath(doc, ["events", 4321, "user", "city"]);
    const block = map.blocks[blockOf(doc, map.blocks, deep)];
    expect(block.kind).toBe(GROUP);
    expect(block.from <= 4321 && 4321 < block.to).toBe(true);
  });
});

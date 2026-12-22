import { describe, expect, it } from "vitest";
import { breakLines, LETTER, LINE } from "./labels";
import { scan } from "./scan";
import { layoutMap, wholePlace } from "./treemap";

describe("breaking a text into lines", () => {
  it("breaks at spaces and keeps every word whole", () => {
    expect(breakLines("Knock on the blue door.", 9, 3)).toBe("Knock on\nthe blue\ndoor.");
    expect(breakLines("Hal", 3, 1)).toBe("Hal");
    expect(breakLines("", 5, 1)).toBe("");
  });
  it("says nothing rather than a fragment", () => {
    expect(breakLines("Stubborn Gull", 5, 9)).toBe(null);
    expect(breakLines("Knock on the blue door.", 9, 2)).toBe(null);
    expect(breakLines("true", 3, 1)).toBe(null);
  });
  it("cuts a long text only where there is room for a good part of it", () => {
    const text = "Boats wait for fog, for tides and for the school on Mir. They do not wait for people.";
    const cut = breakLines(text, 14, 4) as string;
    expect(cut.split("\n")).toHaveLength(4);
    expect(cut.endsWith("…")).toBe(true);
    expect(Math.max(...cut.split("\n").map((line) => line.length))).toBeLessThanOrEqual(14);
  });
  it("fills a block with a code that has no spaces", () => {
    const cut = breakLines("A".repeat(500), 20, 5) as string;
    expect(cut.split("\n").map((line) => line.length)).toEqual([20, 20, 20, 20, 20]);
    expect(breakLines("A".repeat(40), 20, 5)).toBe(`${"A".repeat(20)}\n${"A".repeat(20)}`);
  });
});

describe("words in blocks", () => {
  it("never shows a part of a number, a word or a name", () => {
    const doc = scan(JSON.stringify(Array.from({ length: 60 }, (_, k) => ({ collected: k % 3 === 0, depth: 100 * k + 0.25, name: `Boat ${k}`, note: k % 2 ? "Reverses better than it goes forward." : null }))));
    for (const [width, height] of [[900, 500], [420, 640], [1600, 1000]]) {
      const { blocks } = layoutMap(doc, wholePlace(doc), width, height);
      const leaves = blocks.filter((block) => block.kind > 1 && block.kind < 7);
      expect(leaves.length).toBeGreaterThan(100);
      for (const { node, kind, name, text, w, h } of leaves) {
        const raw = doc.text.slice(doc.start[node], doc.end[node]);
        expect(["", "collected", "depth", "name", "note"].includes(name), name).toBe(true);
        if (kind !== 2) expect(text === "" || text === raw, `${raw}: ${text}`).toBe(true);
        const lines = [...(name ? [name] : []), ...(text ? text.split("\n") : [])];
        expect(Math.max(0, ...lines.map((line) => line.length)) * LETTER).toBeLessThanOrEqual(w);
        expect((lines.length - 1) * LINE).toBeLessThanOrEqual(h);
      }
    }
  });
});

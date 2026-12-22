import { describe, expect, it } from "vitest";
import { insideText, paint, paintFrom } from "./paint";
import { partAround, partBeside } from "./parts";
import { dice } from "./test-values";

const slices = (text: string) => ({ sliceString: (from: number, to: number) => text.slice(from, to) });
const lines = Array.from({ length: 4000 }, (_, k) => `  "boat ${k}": { "seats": ${k * 7} },`).join("\n");

describe("a long text in parts", () => {
  it("cuts between lines and knows their numbers", () => {
    for (const place of [0, 5, 40_000, 77_777, lines.length - 3, lines.length]) {
      const { from, to, line } = partAround(lines, place, 9000);
      expect(from).toBeLessThanOrEqual(place);
      expect(to).toBeGreaterThanOrEqual(place);
      expect(to - from).toBeGreaterThan(4000);
      expect(to - from).toBeLessThanOrEqual(9000);
      expect(from === 0 || lines[from - 1] === "\n").toBe(true);
      expect(to === lines.length || lines[to] === "\n").toBe(true);
      expect(lines.slice(0, from).split("\n").length).toBe(line);
    }
  });
  it("walks from the first part to the last and misses nothing", () => {
    for (const text of [lines, lines.replaceAll("\n", "")]) {
      let part = partAround(text, 0, 9000);
      let steps = 0;
      while (part.to < text.length) {
        const next = partBeside(text, part, 1, 9000);
        expect(next.from).toBeLessThan(part.to);
        expect(next.to).toBeGreaterThan(part.to);
        part = next;
        expect(++steps).toBeLessThan(100);
      }
      while (part.from > 0) {
        const next = partBeside(text, part, -1, 9000);
        expect(next.to).toBeGreaterThan(part.from);
        expect(next.from).toBeLessThan(part.from);
        part = next;
        expect(++steps).toBeLessThan(200);
      }
    }
  });
  it("begins outside of quotes in one endless line", () => {
    const text = lines.replaceAll("\n", "");
    const { from } = partAround(text, 61_234, 9000);
    expect(insideText(slices(text), 0, from)).toBe(false);
    expect(partAround("short", 2, 9000)).toEqual({ from: 0, to: 5, line: 1 });
  });
  it("does not tear a character apart", () => {
    const text = "🚢".repeat(20_000);
    for (const place of [30_001, 30_002]) {
      const { from, to } = partAround(text, place, 9000);
      expect([from % 2, to % 2]).toEqual([0, 0]);
    }
  });
});

describe("colours from the middle of a line", () => {
  it("knows whether it is inside of quotes", () => {
    const random = dice(5);
    let text = "[";
    while (text.length < 300_000) text += `"${"a\\\"b\\\\ c:,".repeat(Math.floor(random() * 900))}",${Math.floor(random() * 1e6)},`;
    const all = slices(text);
    let inside = false;
    const right: boolean[] = [];
    for (let i = 0; i < text.length; i++) {
      right.push(inside);
      if (text[i] === "\\" && inside) right.push((i++, true));
      else if (text[i] === '"') inside = !inside;
    }
    for (let k = 0; k < 400; k++) {
      const place = Math.floor(random() * text.length);
      // Right behind a backslash both answers are fine: the next character belongs to it.
      if (text[place - 1] !== "\\") expect(insideText(all, 0, place)).toBe(right[place]);
    }
  });
  it("paints the rest of a text, and what follows it", () => {
    expect(paintFrom('gull", 48', true).map(({ text, tone }) => [text, tone])).toEqual([['gull"', "text"], [", ", "mark"], ["48", "number"]]);
    expect(paintFrom('ne": 1', true)[0]).toMatchObject({ text: 'ne"', tone: "name" });
    expect(paintFrom('", 1', true)[0]).toMatchObject({ text: '"', tone: "text" });
    expect(paintFrom("[1]", false)).toEqual(paint("[1]"));
  });
});

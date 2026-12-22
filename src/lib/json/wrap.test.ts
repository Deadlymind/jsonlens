import { describe, expect, it } from "vitest";
import { scan } from "./scan";
import { wrapLines } from "./wrap";
import { excerpt, type Line } from "./write";

const plain = (lines: readonly Line[]) => lines.map((line) => " ".repeat(line.indent) + line.tokens.map((token) => token.text).join("").trimEnd());

describe("wrapping coloured lines", () => {
  const doc = scan('{"found":"2026-05-19","note":"We will pay you to collect it.","code":"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJ"}');
  it("breaks at spaces and goes on further in", () => {
    const { lines, cut } = wrapLines(excerpt(doc, 0, { width: 20 }).lines, 30, 20);
    expect(plain(lines)).toEqual(["{", '  "found": "2026-05-19",', '  "note": "We will pay you to', '    collect it.",', '  "code": "ABCDEFGHIJKLMNOPQRS', '    TUVWXYZ0123456789ABCDEFGHI', '    J"', "}"]);
    expect(cut).toBe(false);
  });
  it("keeps colours and values of the pieces", () => {
    const { lines } = wrapLines(excerpt(doc, 0, { width: 20 }).lines, 30, 20);
    expect(lines[3].tokens[0]).toMatchObject({ tone: "text", node: 2 });
  });
  it("stops after so many lines and says so", () => {
    const { lines, cut } = wrapLines(excerpt(doc, 0, { width: 20 }).lines, 30, 3);
    expect(lines).toHaveLength(3);
    expect(cut).toBe(true);
  });
  it("loses no letter, whatever the width", () => {
    const { lines } = excerpt(doc, 0, { width: 60 });
    const letters = (text: string) => text.replace(/\s/g, "");
    for (let width = 8; width < 60; width++) {
      const wrapped = wrapLines(lines, width, 1000).lines;
      expect(letters(plain(wrapped).join(""))).toBe(letters(plain(lines).join("")));
      expect(Math.max(...plain(wrapped).map((line) => line.length)), String(width)).toBeLessThanOrEqual(width);
    }
  });
});

import { describe, expect, it } from "vitest";
import { linesAround, paint } from "./paint";

const words = (line: string) => paint(line).map(({ tone, text }) => `${tone}:${text}`);
const text = '{\n  "a": 1,\n  "b": False,\n  "c": null\n}';

describe("colouring a few lines", () => {
  it("knows names, texts, numbers and words, and loses nothing", () => {
    expect(words('"a": "x", -1.5')).toEqual(['name:"a"', "mark:: ", 'text:"x"', "mark:, ", "number:-1.5"]);
    expect(words("[true, null] // why")).toEqual(["mark:[", "bool:true", "mark:, ", "null:null", "mark:] ", "note:// why"]);
    for (const line of ['{"a" : "unfinished', "x: 'y' \\ \"\\\"\" /* a */ 1e-5 tfn -", "", "\t"]) expect(paint(line).map((token) => token.text).join("")).toBe(line);
  });
  it("cuts out the lines around a place", () => {
    const around = linesAround(text, text.indexOf("False"), 1, 1);
    expect(around).toMatchObject({ first: 2, at: 1, column: 7 });
    expect(around.lines.map((line) => " ".repeat(line.indent) + line.tokens.map((token) => token.text).join(""))).toEqual(['  "a": 1,', '  "b": False,', '  "c": null']);
    expect(linesAround(text, 0, 3, 0).lines).toHaveLength(1);
    expect(linesAround(text, text.length, 0, 3)).toMatchObject({ first: 5, at: 0, column: 1 });
  });
  it("keeps the place in sight in one endless line", () => {
    const long = `[${"1234567,".repeat(500)}oops]`;
    const { lines, column } = linesAround(long, long.indexOf("oops"), 2, 2, 40);
    const shown = lines[0].tokens.map((token) => token.text).join("");
    expect(shown.slice(column, column + 4)).toBe("oops");
    expect(shown.length).toBeLessThan(45);
  });
});

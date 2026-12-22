import { describe, expect, it } from "vitest";
import { readDocument, scan } from "./scan";
import { dice, randomValue } from "./test-values";
import { excerpt, format, preview, toLines } from "./write";

describe("formatting", () => {
  it("writes what JSON.stringify writes", () => {
    const roll = dice(3);
    for (let k = 0; k < 500; k++) {
      const value = randomValue(roll);
      const doc = scan(JSON.stringify(value));
      expect(format(doc, "2")).toBe(JSON.stringify(value, null, 2));
      expect(format(doc, "4")).toBe(JSON.stringify(value, null, 4));
      expect(format(doc, "tab")).toBe(JSON.stringify(value, null, "\t"));
      expect(format(scan(JSON.stringify(value, null, 2)), "min")).toBe(JSON.stringify(value));
      expect(JSON.parse(format(doc, "fit"))).toEqual(value);
    }
  });

  it("changes nothing but spacing", () => {
    const doc = scan('{"id":12345678901234567890,"rate":1.0,"big":1E3,"id":2,"path":"a\\/b"}');
    expect(format(doc, "2")).toBe('{\n  "id": 12345678901234567890,\n  "rate": 1.0,\n  "big": 1E3,\n  "id": 2,\n  "path": "a\\/b"\n}');
  });

  it("sorts names and leaves lists alone", () => {
    const doc = scan('{"b":[{"z":1,"a":2.50}],"10":0,"9":0,"a":1}');
    expect(format(doc, "min", { sort: true })).toBe('{"10":0,"9":0,"a":1,"b":[{"a":2.50,"z":1}]}');
  });

  it("keeps short things on one line when asked", () => {
    const doc = scan(JSON.stringify({ at: { lat: 61.2, lon: -4.9 }, tides: Array.from({ length: 60 }, (_, k) => k / 10), name: "x".repeat(90) }));
    const lines = format(doc, "fit").split("\n");
    expect(lines[1]).toBe('  "at": { "lat": 61.2, "lon": -4.9 },');
    expect(lines[2]).toBe('  "tides": [');
    expect(lines.every((line) => line.length <= 88 || line.includes("xxx"))).toBe(true);
    expect(lines.length).toBeLessThan(12);
  });

  it("does not mind depth", () => {
    const deep = "[".repeat(5000) + "]".repeat(5000);
    expect(format(scan(deep), "min")).toBe(deep);
  });
});

describe("JSON Lines", () => {
  it("turns a list into lines and lines into a list", () => {
    const doc = scan('[{"a": 1.0},\n [2, 3], "x"]');
    expect(toLines(doc)).toBe('{"a":1.0}\n[2,3]\n"x"\n');
    const rows = readDocument('{"a": 1.0}\n[2, 3]\n"x"\n');
    expect(toLines(rows)).toBe('{"a":1.0}\n[2,3]\n"x"\n');
    expect(format(rows, "min")).toBe('{"a":1.0}\n[2,3]\n"x"');
    expect(format(rows, "min", { list: true })).toBe('[{"a":1.0},[2,3],"x"]');
  });

  it("takes a list from inside a document", () => {
    const doc = scan('{"events": [1, 2]}');
    expect(toLines(doc, 1)).toBe("1\n2\n");
  });
});

describe("excerpts", () => {
  it("stops after the wanted number of lines", () => {
    const doc = scan(JSON.stringify(Array.from({ length: 5000 }, (_, id) => ({ id, name: "a name that is long enough to need its own line" }))));
    const part = excerpt(doc, 0, { lines: 6 });
    expect(part.lines).toHaveLength(6);
    expect(part.cut).toBe(true);
    expect(part.lines[0].tokens[0]).toMatchObject({ text: "[", tone: "mark", node: 0 });
  });

  it("cuts a very long text", () => {
    const doc = scan(JSON.stringify({ logo: "A".repeat(9000) }));
    const part = excerpt(doc, 1, { clip: 100, name: true });
    expect(part.lines[0].tokens.map((token) => token.tone)).toEqual(["name", "mark", "text"]);
    expect(part.lines[0].tokens[2].text).toHaveLength(101);
  });

  it("describes a value in one line", () => {
    const doc = scan('{"id": 7, "at": {"x": 1}, "tags": [], "note": "a rather long note about nothing at all"}');
    expect(preview(doc, 0, 40)).toBe('{ id: 7, at: {…}, tags: [], note: "a rathe… }');
    expect(preview(doc, 0)).toBe('{ id: 7, at: {…}, tags: [], note: "a rather long note about nothing at all" }');
    expect(preview(scan("[]"), 0)).toBe("[]");
  });
});

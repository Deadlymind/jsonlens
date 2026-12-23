import { describe, expect, it } from "vitest";
import { writeCsv } from "./csv";
import { csvToJson, yamlToJson } from "./foreign";
import { Notes } from "./notes";
import { scan } from "./scan";
import { Session, type ExportFormat, type ExportOptions } from "./session";
import { readTable } from "./table";
import { dice, exactly, randomJson, randomObject } from "./test-values";
import { format } from "./write";
import { toYaml } from "./yaml-write";

// Another notation gives back exactly what went in, or somebody is told what could not be carried over.

const reading = { delimiter: "auto", header: true, nested: true, detect: true } as const;
const options: ExportOptions = { indent: "2", sort: false, delimiter: ",", header: true, nested: true, rootName: "Root" };
const exported = (text: string, to: ExportFormat, more: Partial<ExportOptions> = {}) => {
  const session = new Session();
  session.open({ text, version: 1 });
  return session.export({ format: to, options: { ...options, ...more } });
};
const kinds = (notes: Notes) => notes.list.map(({ kind }) => kind);

describe("there and back", () => {
  it("keeps every digit, name and letter in other spacing", () => {
    const roll = dice(5);
    for (let k = 0; k < 1500; k++) {
      const text = randomJson(roll, 4, true);
      for (const indent of ["2", "tab", "min", "fit"] as const) expect(exactly(format(scan(text), indent)), text).toBe(exactly(text));
    }
  });

  it("keeps them in YAML", () => {
    const roll = dice(23);
    for (let k = 0; k < 3000; k++) {
      const text = randomJson(roll, 4);
      const notes = new Notes();
      const yaml = toYaml(scan(text), k % 2 ? 2 : 4, notes);
      expect(exactly(yamlToJson(yaml, notes)), yaml).toBe(exactly(text));
      expect(kinds(notes), yaml).toEqual([]);
    }
  });

  it("keeps the last of two values with one name in YAML, and says so", () => {
    const notes = new Notes();
    expect(toYaml(scan('{"a":1,"b":2,"a":3}'), 2, notes)).toBe("a: 3\nb: 2\n");
    expect(notes.list).toEqual([{ kind: "doubled", count: 1, was: "a", now: "" }]);
  });

  it("keeps the rows of a table in CSV, or says what does not fit into one", () => {
    const roll = dice(77);
    let exact = 0;
    for (let k = 0; k < 6000; k++) {
      const wide = k % 3 === 0;
      const rows = Array.from({ length: 1 + Math.floor(roll() * 4) }, () => (wide ? randomJson(roll, 2) : randomObject(roll, 2)));
      const text = `[${rows.join(",")}]`;
      const doc = scan(text);
      const notes = new Notes();
      const csv = writeCsv(doc, readTable(doc, 0, { nested: true, lists: true, limit: 5000 }), { delimiter: ([",", ";", "\t", "|"] as const)[k % 4], header: true }, undefined, undefined, notes);
      const back = csvToJson(csv, { ...reading, delimiter: ([",", ";", "\t", "|"] as const)[k % 4] }, notes);
      if (kinds(notes).length) continue;
      expect(exactly(back), `${text}\n${csv}`).toBe(exactly(text));
      exact++;
    }
    expect(exact).toBeGreaterThan(200);
  });

  it("has nothing to say about an ordinary table, and gives back every digit of it", () => {
    const roll = dice(41);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(roll() * list.length) % list.length];
    const cells = ["0", "-0", "1.10", "1.0", "3.14159265358979323846", "1E5", "9007199254740991", "true", "false", "null", '""', '" pad "', '"12"', '"1.0"', '"true"', '"null"', '"NULL"', '"a,b"', '"a;b"', '"say \\"hi\\""', '"one\\ntwo"', '"one\\r\\ntwo"', '"007"', '"=1+1"', '"2026-03-14"', '"12345678901234567890"', '"\\u2028"', '"\\ufeffx"', '"é 😀"', '"hello world"', '"Ada, of Hal"', '"x | y"', '"a; b"'];
    // Every row has the same names, which is what makes a list a table.
    const shapes = [
      (cell: () => string) => `{"id":${cell()},"name":${cell()},"No.":${cell()}}`,
      (cell: () => string) => `{"b":${cell()},"10":${cell()},"2":${cell()},"a":${cell()}}`,
      (cell: () => string) => `{"at":{"lat":${cell()},"lon":${cell()}},"St. Gallen":${cell()},"x y":${cell()}}`,
      (cell: () => string) => `{"only":${cell()}}`,
      (cell: () => string) => `{"tags":[${Array.from({ length: Math.floor(roll() * 4) }, cell).join(",")}],"n":{"deep":[${cell()},${cell()}]}}`,
    ];
    for (let k = 0; k < 4000; k++) {
      const shape = shapes[k % shapes.length];
      const text = `[${Array.from({ length: 1 + Math.floor(roll() * 5) }, () => shape(() => pick(cells))).join(",")}]`;
      const doc = scan(text);
      const notes = new Notes();
      const delimiter = ([",", ";", "\t", "|"] as const)[k % 4];
      const csv = writeCsv(doc, readTable(doc, 0, { nested: true, lists: true }), { delimiter, header: true }, undefined, undefined, notes);
      expect(exactly(csvToJson(csv, { ...reading, delimiter }, notes)), `${text}\n${csv}`).toBe(exactly(text));
      // Also when nobody says which sign is between the cells.
      expect(exactly(csvToJson(csv, reading, notes)), `${text}\n${csv}`).toBe(exactly(text));
      expect(kinds(notes), text).toEqual([]);
    }
  });

  it("keeps the items of a list as JSON Lines", () => {
    const roll = dice(8);
    for (let k = 0; k < 600; k++) {
      const items = Array.from({ length: 1 + Math.floor(roll() * 4) }, () => randomJson(roll, 3, true));
      const { text, notes } = exported(`[${items.join(", ")}]`, "lines");
      expect(text.trimEnd().split("\n").map(exactly)).toEqual(items.map(exactly));
      expect(notes).toEqual([]);
    }
  });
});

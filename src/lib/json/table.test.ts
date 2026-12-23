import { describe, expect, it } from "vitest";
import { nodeAtPath, scan } from "./scan";
import { csvField, writeCsv } from "./csv";
import { arrange, cellText, cellsOf, readTable, rowText, summarise, tablesIn } from "./table";

const fleet = scan(
  JSON.stringify({
    boats: [
      { name: "Gull", seats: 48, at: { lat: 61.2, lon: -4.9 }, tags: ["old", "red"], horn: true },
      { name: "auk", seats: 9, at: { lat: 60 }, horn: null },
      { name: "Tern", seats: 120, note: 'says "beep"' },
      { name: "", at: {}, seats: 48.0, horn: false },
    ],
    ports: { hal: { depth: 3 }, mir: { depth: 5, name: "Mir" } },
    grid: [[1, 2], [3, 4, 5]],
    words: ["a", "b"],
  }),
);
const boats = nodeAtPath(fleet, ["boats"]);
const table = readTable(fleet, boats);
const names = (order: Int32Array) => Array.from(order, (row) => cellText(fleet, cellsOf(fleet, table, table.rows[row])[0]));
const view = (filters: Record<string, string>, sort: { key: string; down: boolean } | null = null) => names(arrange(fleet, table, { sort, filters }));

describe("a list as a table", () => {
  it("has one column per name, objects taken apart", () => {
    expect(table.columns.map((column) => column.key)).toEqual(["name", "seats", "at.lat", "at.lon", "tags", "horn", "note", "at"]);
    // Empty texts and null are no value: the same count as in the filter for empty cells and in the totals.
    expect(table.columns.map((column) => column.filled)).toEqual([3, 4, 2, 1, 1, 2, 1, 1]);
    // Objects, lists, texts, numbers, true, false, null: this is what the bar under a name draws.
    expect(table.columns[0].kinds).toEqual([0, 0, 4, 0, 0, 0, 0]);
    expect(table.columns[5].kinds).toEqual([0, 0, 0, 0, 1, 1, 1]);
    const cells = cellsOf(fleet, table, table.rows[1]);
    expect(Array.from(cells, (node) => cellText(fleet, node))).toEqual(["auk", "9", "60", "", "", "null", "", ""]);
    expect(readTable(fleet, boats, { nested: false, lists: false }).columns.map((column) => column.key)).toEqual(["name", "seats", "at", "tags", "horn", "note"]);
  });

  it("reads objects, lists of lists and single values too", () => {
    const ports = readTable(fleet, nodeAtPath(fleet, ["ports"]));
    expect(ports.named).toBe(true);
    expect(writeCsv(fleet, ports, { delimiter: ",", header: true })).toBe("_name,depth,name\nhal,3,\nmir,5,Mir");
    const grid = readTable(fleet, nodeAtPath(fleet, ["grid"]));
    expect(grid.columns.map((column) => column.key)).toEqual(["0", "1", "2"]);
    const words = readTable(fleet, nodeAtPath(fleet, ["words"]));
    expect(writeCsv(fleet, words, { delimiter: ";", header: true })).toBe("value\na\nb");
  });

  it("sorts numbers as numbers, words as people do, and leaves empty cells at the end", () => {
    expect(view({}, { key: "seats", down: false })).toEqual(["auk", "Gull", "", "Tern"]);
    expect(view({}, { key: "seats", down: true })).toEqual(["Tern", "Gull", "", "auk"]);
    expect(view({}, { key: "name", down: false })).toEqual(["", "auk", "Gull", "Tern"]);
    expect(view({}, { key: "at.lat", down: true })).toEqual(["Gull", "auk", "Tern", ""]);
    expect(view({}, { key: "gone", down: true })).toEqual(["Gull", "auk", "Tern", ""]);
  });

  it("filters by words, exact values, comparisons and emptiness", () => {
    expect(view({ name: "u" })).toEqual(["Gull", "auk"]);
    expect(view({ seats: ">=48" })).toEqual(["Gull", "Tern", ""]);
    expect(view({ seats: "< 48" })).toEqual(["auk"]);
    expect(view({ name: "=gull" })).toEqual(["Gull"]);
    expect(view({ name: "!gull" })).toEqual(["auk", "Tern", ""]);
    expect(view({ horn: "=" })).toEqual(["auk", "Tern"]);
    expect(view({ horn: "!" })).toEqual(["Gull", ""]);
    expect(view({ name: "> H" })).toEqual(["auk", "Tern"]);
    expect(view({ name: "u", seats: "9" })).toEqual(["auk"]);
  });

  it("adds a column up", () => {
    const all = arrange(fleet, table, { sort: null, filters: {} });
    expect(summarise(fleet, table, all, 1)).toEqual({ filled: 4, empty: 0, numbers: 4, least: "9", most: "120", sum: "225" });
    expect(summarise(fleet, table, all, 5)).toMatchObject({ filled: 2, empty: 2, numbers: 0 });
    for (const { key } of table.columns) {
      const k = table.columns.findIndex((column) => column.key === key);
      expect([key, view({ [key]: "=" }).length]).toEqual([key, summarise(fleet, table, all, k).empty]);
      expect([key, table.columns[k].filled]).toEqual([key, summarise(fleet, table, all, k).filled]);
    }
  });

  it("adds up without rounding", () => {
    const total = (numbers: string) => {
      const doc = scan(`[${numbers}]`);
      const one = readTable(doc, 0);
      return summarise(doc, one, arrange(doc, one, { sort: null, filters: {} }), 0);
    };
    // 0.1 + 0.2 is 0.30000000000000004 for a computer that rounds, and 9007199254740993 becomes …992.
    expect(total("0.1,0.2")).toMatchObject({ sum: "0.3", least: "0.1", most: "0.2" });
    expect(total("9007199254740993,1")).toMatchObject({ sum: "9007199254740994", least: "1", most: "9007199254740993" });
    expect(total("1e3,-2.50,1.5")).toMatchObject({ sum: "999", least: "-2.50", most: "1e3" });
  });

  it("compares numbers by value and keeps names with a dot apart", () => {
    const doc = scan('[{"n":0},{"n":0.0},{"n":-0},{"n":1.0},{"n":"0"},{"n":""}]');
    const one = readTable(doc, 0);
    const rows = (filter: string) => Array.from(arrange(doc, one, { sort: null, filters: { n: filter } }));
    expect(rows("=0")).toEqual([0, 1, 2, 4]);
    expect(rows("!=0")).toEqual([3, 5]);
    expect(rows("<>0")).toEqual([3, 5]);
    expect(rows("=1")).toEqual([3]);
    // Without a 0 anywhere: 1.0 has one.
    expect(rows("!0")).toEqual([5]);
    const dots = scan('[{"a.b":1,"a":{"b":2}}]');
    const two = readTable(dots, 0);
    expect(two.columns.map(({ path }) => path)).toEqual([["a.b"], ["a", "b"]]);
    expect(new Set(two.columns.map(({ key }) => key)).size).toBe(2);
  });

  it("writes a row without its hidden columns as the object it is", () => {
    const hidden = (...keys: string[]) => new Set(keys.map((key) => table.columns.findIndex((column) => column.key === key)));
    // harbour: {lat} stays an object, and does not become "at.lat".
    expect(rowText(fleet, table, table.rows[0], hidden("at.lon", "tags", "horn"))).toBe('{"name":"Gull","seats":48,"at":{"lat":61.2}}');
    expect(rowText(fleet, table, table.rows[1], hidden("name", "seats", "at.lat", "horn", "at"))).toBe(null);
  });

  it("finds the lists worth looking at", () => {
    expect(tablesIn(fleet)[0]).toBe(boats);
    expect(tablesIn(fleet)).toContain(nodeAtPath(fleet, ["ports"]));
    expect(tablesIn(scan('{"a":1}'))).toEqual([]);
  });
});

describe("CSV", () => {
  it("quotes what needs it and keeps every digit", () => {
    expect([csvField("a,b", ","), csvField("a,b", ";"), csvField('say "x"', ","), csvField(" x", ","), csvField("a\nb", ","), csvField("", ",")]).toEqual(['"a,b"', "a,b", '"say ""x"""', '" x"', '"a\nb"', ""]);
    const doc = scan('[{"id":12345678901234567890,"p":1.50,"l":[1, 2]},{"id":2,"constructor":"x"}]');
    expect(writeCsv(doc, readTable(doc, 0), { delimiter: ",", header: true })).toBe('id,p,l,constructor\n12345678901234567890,1.50,"[1,2]",\n2,,,x');
  });
  it("writes only the rows and columns that are shown", () => {
    expect(writeCsv(fleet, table, { delimiter: "\t", header: false }, [2, 0], [0, 1])).toBe("Tern\t120\nGull\t48");
  });
});

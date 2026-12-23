import { describe, expect, it } from "vitest";
import type { Edit } from "./edit";
import { applyPatches, invertPatches, type Patch } from "./patches";
import type { PathSegment } from "./paths";
import { Session, type ExportFormat, type ExportOptions, type Zoom } from "./session";

const fleet = `{
  "line": "Puffin Line",
  "boats": [
    { "name": "Stubborn Gull", "seats": 48 },
    { "name": "Second Try", "seats": 32 }
  ],
  "ports": { "hal": { "depth": 3.50 }, "mir": { "depth": 5 } }
}`;

/** A session together with the text it stands for, the way the page keeps it. */
class Desk {
  session = new Session();
  text: string;
  version = 1;
  constructor(text: string) {
    this.text = text;
    this.session.open({ text, version: 1 });
  }
  patch(patches: Patch[], plan?: number) {
    this.text = applyPatches(this.text, patches);
    this.session.change(plan === undefined ? { patches, version: ++this.version } : { plan, version: ++this.version });
    return this.session.summary();
  }
  edit(edit: Edit) {
    const { patches, plan, select } = this.session.edit(edit);
    const back = invertPatches(this.text, patches);
    this.patch(patches, plan);
    return { back, select };
  }
  at(...path: (string | number)[]) {
    const found = this.session.detail({ path });
    if (!found) throw new Error(`nothing at ${path.join(".")}`);
    return found.node;
  }
  rows() {
    return this.session.rows({ from: 0, to: 1000 }).rows.map((row) => `${" ".repeat(row.depth)}${row.name ?? row.order}${row.open ? ":" : ` ${row.preview}`}`);
  }
}

const options: ExportOptions = { indent: "2", sort: false, delimiter: ",", header: true, nested: true, rootName: "Root" };

describe("one document", () => {
  it("knows its size, its values and its branches", () => {
    const desk = new Desk(fleet);
    expect(desk.session.summary()).toMatchObject({ empty: false, values: 14, depth: 3, objects: 6, arrays: 1, lines: false, faultCount: 0, size: fleet.length });
    expect(desk.rows()).toHaveLength(14);
    expect(desk.session.summary().bytes).toBe(JSON.stringify(JSON.parse(fleet)).length + 1);
  });

  it("describes the value at a place in the text", () => {
    const desk = new Desk(fleet);
    const detail = desk.session.detail({ offset: fleet.indexOf("48") });
    expect(detail).toMatchObject({ path: ["boats", 0, "seats"], raw: "48", line: 4, name: "seats", inside: 0, siblings: 2, order: 1 });
    expect(detail?.trail.map((crumb) => crumb.title ?? crumb.name ?? crumb.order)).toEqual([0, "boats", "Stubborn Gull", "seats"]);
    expect(desk.session.detail({ path: ["nowhere"] })).toBeNull();
  });

  it("keeps branches open while the text around them changes", () => {
    const desk = new Desk(fleet);
    desk.session.fold({ node: 0, all: true, open: false });
    desk.session.fold({ node: desk.at("ports"), open: true });
    const before = desk.rows();
    expect(before).toEqual(["0:", ' line "Puffin Line"', " boats Stubborn Gull, Second Try", " ports:", "  hal { depth: 3.50 }", "  mir { depth: 5 }"]);
    // Typing at the start, twice, without looking in between.
    const from = fleet.indexOf('"Puffin');
    desk.text = applyPatches(desk.text, [{ from, to: from, insert: "" }]);
    desk.session.change({ patches: [{ from: from + 1, to: from + 1, insert: "The " }], version: 2 });
    desk.session.change({ patches: [{ from: from + 5, to: from + 5, insert: "old " }], version: 3 });
    expect(desk.rows()).toEqual(before.map((row) => row.replace("Puffin", "The old Puffin")));
    // A new layout of the whole text, and sorted names.
    for (const how of [{ indent: "min" }, { indent: "tab", sort: true }] as const) {
      const { plan } = desk.session.reformat(how);
      desk.session.change({ plan, version: ++desk.version });
      expect(desk.rows()).toContain("  mir { depth: 5 }");
      expect(desk.rows()).toHaveLength(6);
    }
  });

  it("follows a branch that moves, and takes a change back", () => {
    const desk = new Desk(fleet);
    desk.session.fold({ node: 0, all: true, open: false });
    desk.session.fold({ node: desk.at("boats"), open: true });
    desk.session.fold({ node: desk.at("boats", 0), open: true });
    const before = desk.rows();
    const { back, select } = desk.edit({ do: "move", node: desk.at("boats", 0), to: 1 });
    expect(desk.rows().slice(2, 7)).toEqual([" boats:", '  0 { name: "Second Try", seats: 32 }', "  1:", '   name "Stubborn Gull"', "   seats 48"]);
    expect(desk.session.detail({ offset: select })?.path).toEqual(["boats", 1]);
    desk.patch(back);
    expect(desk.text).toBe(fleet);
    expect(desk.rows()[2]).toBe(before[2]);
  });

  it("shows the part that can be read of a broken text", () => {
    const desk = new Desk('{"a": [1, 2], "b": oops}');
    const summary = desk.session.summary();
    expect(summary.faults[0]).toMatchObject({ line: 1, column: 20 });
    expect(summary.read).toBe(19);
    expect(desk.rows()).toEqual(["0:", " a:", "  0 1", "  1 2"]);
    expect(() => desk.session.export({ format: "json", options })).toThrow("not valid");
    const { plan, patches, fixes } = desk.session.mend();
    expect(fixes.map((fix) => fix.what)).toEqual(["added quotes around unquoted text"]);
    expect(desk.patch(patches, plan).faultCount).toBe(0);
    expect(desk.text).toBe('{"a": [1, 2], "b": "oops"}');
  });

  it("treats an empty text as empty, not as broken", () => {
    expect(new Desk("  \n ").session.summary()).toMatchObject({ empty: true, faultCount: 0, values: 0, rows: 0 });
    expect(new Desk("").session.map({ place: null, width: 100, height: 100 }).blocks).toEqual([]);
  });

  it("warns about names that occur twice", () => {
    expect(new Desk('{"a":1,"b":{"a":2,"a":3}}').session.summary().repeated).toMatchObject([{ name: "a", path: ["b", "a"] }]);
  });
});

describe("finding", () => {
  it("steps through words and marks them in every view", () => {
    const desk = new Desk(fleet);
    expect(desk.session.find({ typed: "depth" })).toMatchObject({ kind: "words", total: 2, count: 2, error: null });
    const first = desk.session.step({ from: 0, by: 1 });
    expect(desk.session.detail({ node: first?.node })?.path).toEqual(["ports", "hal", "depth"]);
    const second = desk.session.step({ from: first?.node ?? 0, by: 1 });
    expect(second?.index).toBe(1);
    expect(desk.session.step({ from: second?.node ?? 0, by: 1 })?.index).toBe(0);
    expect(desk.session.step({ from: 0, by: -1 })?.index).toBe(1);
    expect(desk.session.spans({ from: 0, to: fleet.length }).map(([from, to]) => fleet.slice(from, to))).toEqual(['"depth": 3.50', '"depth": 5']);
    expect(desk.session.rows({ from: 0, to: 99 }).rows.filter((row) => row.found)).toHaveLength(2);
    const map = desk.session.map({ place: null, width: 800, height: 600 });
    expect(map.hits?.filter((_, k) => !map.blocks[k].open).reduce((sum, hits) => sum + hits, 0)).toBe(2);
  });

  it("lights everything in an object that was found, unless something inside of it was found as well", () => {
    const desk = new Desk(fleet);
    const lit = (typed: string, zoom: Zoom | null = null) => {
      desk.session.find({ typed });
      const { blocks, hits } = desk.session.chart({ zoom, node: zoom ? desk.at(...zoom.path) : 0, width: 900, height: 700 });
      return hits ? blocks.flatMap(({ node, count, kind }, k) => (hits[k] && !(kind < 2 && count) ? [desk.session.detail({ node })?.path.join(".")] : [])) : null;
    };
    expect(lit("$.boats[0]")?.sort()).toEqual(["boats.0.name", "boats.0.seats"]);
    expect(lit("$..depth")?.sort()).toEqual(["ports.hal.depth", "ports.mir.depth"]);
    // One boat and a value in it: the value says more.
    expect(lit("$['boats', 'boats'][1]['name', 'seats']")).toHaveLength(2);
    // Zoomed into the found branch, all of it is lit.
    expect(lit("$.boats", { path: ["boats", 1], run: null })).toHaveLength(2);
    expect(lit("nothing like this")).toBeNull();
  });

  it("zooms the map to a branch and out again when the selection leaves it", () => {
    const desk = new Desk(fleet);
    const ask = (zoom: Zoom | null, ...path: PathSegment[]) => desk.session.chart({ zoom, node: desk.at(...path), width: 600, height: 400 });
    const boats: Zoom = { path: ["boats"], run: null };
    expect(ask(null, "boats", 0)).toMatchObject({ zoom: null, trail: [{ node: 0 }] });
    const inside = ask(boats, "boats", 1, "seats");
    expect(inside.zoom).toEqual(boats);
    expect(inside.blocks[inside.chosen]).toMatchObject({ name: "seats", text: "32" });
    // The branch itself is selected: it fills the map, so no block stands for it.
    expect(ask(boats, "boats")).toMatchObject({ zoom: boats, chosen: -1 });
    expect(ask(boats, "ports", "hal").zoom).toBeNull();
    expect(ask({ path: ["boats", 0], run: null }, "boats", 1).zoom).toEqual(boats);
    expect(ask({ path: ["boats"], run: [0, 1] }, "boats", 0, "name").zoom).toEqual({ path: ["boats"], run: [0, 1] });
    expect(ask({ path: ["boats"], run: [0, 1] }, "boats", 1).zoom).toEqual(boats);
    expect(ask({ path: ["gone"], run: null }, "line").zoom).toBeNull();
    const marked = desk.session.chart({ zoom: null, node: 0, marks: [desk.at("ports", "mir", "depth"), desk.at("line")], width: 600, height: 400 });
    expect(marked.hits?.filter((_, k) => !marked.blocks[k].open).reduce((sum, hits) => sum + hits, 0)).toBe(2);
  });

  it("answers a JSONPath, or says where the mistake is", () => {
    const desk = new Desk(fleet);
    expect(desk.session.find({ typed: "$.boats[?@.seats > 40].name" })).toMatchObject({ kind: "path", total: 1 });
    expect(desk.session.foundItems({ from: 0, to: 10 })).toMatchObject([{ path: ["boats", 0, "name"], preview: '"Stubborn Gull"' }]);
    expect(desk.session.foundText({ as: "paths" })).toBe("$.boats[0].name");
    expect(desk.session.foundText({ as: "values" })).toBe('[\n  "Stubborn Gull"\n]');
    expect(desk.session.find({ typed: "$.boats[" })).toMatchObject({ total: 0, error: { position: 8 } });
  });
});

describe("tables and other notations", () => {
  const open = (desk: Desk, source: number, filters = {}) => desk.session.openTable({ source, view: { sort: { key: "seats", down: false }, filters } });

  it("sorts and filters a list, and writes what is shown", () => {
    const desk = new Desk(fleet);
    expect(desk.session.tables()[0]).toMatchObject({ path: ["boats"], count: 2, objects: true });
    expect(open(desk, desk.at("boats"))).toMatchObject({ rows: 2, all: 2, columns: [{ key: "name" }, { key: "seats" }] });
    expect(desk.session.tableRows({ from: 0, to: 9, columns: [0] }).map((row) => row.cells[0].text)).toEqual(["Second Try", "Stubborn Gull"]);
    expect(desk.session.tableText({ as: "csv", hidden: [], delimiter: ";" })).toEqual({ text: "name;seats\nSecond Try;32\nStubborn Gull;48", notes: [] });
    expect(desk.session.tableText({ as: "lines", hidden: ["name"], delimiter: "," }).text).toBe('{"seats":32}\n{"seats":48}\n');
    expect(desk.session.tableRowOf({ node: desk.at("boats", 0, "seats") })).toEqual({ row: 1, column: 1 });
    expect(open(desk, desk.at("boats"), { seats: "> 40" }).rows).toBe(1);
    expect(desk.session.tableRowOf({ node: desk.at("boats", 1) }).row).toBe(-1);
    // Saved right after a change, before the table was drawn again.
    desk.edit({ do: "set", node: desk.at("boats", 0, "name"), value: '"Gull"' });
    expect(desk.session.tableText({ as: "csv", hidden: ["seats"], delimiter: "," }).text).toBe("name\nGull");
    desk.session.open({ text: "[1, 2]", version: 9 });
    expect(desk.session.tableText({ as: "csv", hidden: [], delimiter: "," }).text).toBe("");
  });

  it("exports every format with the digits as they were", () => {
    const desk = new Desk(fleet);
    const text = (format: ExportFormat, node?: number) => desk.session.export({ format, options, node }).text;
    expect(text("min")).toContain('"depth":3.50');
    expect(JSON.parse(text("json"))).toEqual(JSON.parse(fleet));
    expect(text("yaml")).toContain("ports:\n  hal:\n    depth: 3.50\n");
    expect(text("types")).toContain("boats: Boat[];");
    expect(JSON.parse(text("schema"))).toMatchObject({ type: "object", required: ["line", "boats", "ports"] });
    // A table holds the list only: what stands next to it is named.
    expect(desk.session.export({ format: "csv", options })).toEqual({ text: "name,seats\nStubborn Gull,48\nSecond Try,32", notes: [{ kind: "beside", count: 2, was: "boats", now: "line" }] });
    expect(text("lines")).toBe('{"name":"Stubborn Gull","seats":48}\n{"name":"Second Try","seats":32}\n');
    expect(text("json", desk.at("ports", "mir"))).toBe('{\n  "depth": 5\n}');
  });

  it("names what a list for a spreadsheet leaves out", () => {
    const notes = (source: string, format: ExportFormat) => new Desk(source).session.export({ format, options }).notes;
    const page = '{"count":3,"next":"abc","events":[{"id":1},{"id":2}]}';
    for (const format of ["csv", "lines"] as const) {
      expect(notes(page, format)).toEqual([{ kind: "beside", count: 2, was: "events", now: "count" }]);
      expect(notes('{"events":[{"id":1}]}', format)).toEqual([{ kind: "rows", count: 1, was: "events", now: "" }]);
      expect(notes('{"id":1}', format)).toEqual([{ kind: "oneRow", count: 1, was: "", now: "" }]);
      expect(notes('[{"id":1}]', format)).toEqual([]);
      expect(new Desk("[]").session.export({ format, options })).toEqual({ text: "", notes: [], empty: true });
    }
    expect(new Desk(page).session.export({ format: "json", options }).notes).toEqual([]);
  });

  it("writes all columns of a wide table, also those that the screen leaves out", () => {
    const row = `{${Array.from({ length: 700 }, (_, k) => `"c${k}":${k}`).join(",")}}`;
    const desk = new Desk(`[${row}]`);
    const { columns, cut } = desk.session.openTable({ source: 0, view: { sort: null, filters: {} } });
    expect([columns.length, cut]).toEqual([500, true]);
    const shown = desk.session.tableText({ as: "csv", hidden: ["c1"], delimiter: "," }).text.split("\n");
    expect(shown[0].split(",")).toHaveLength(699);
    expect(shown[1].endsWith(",698,699")).toBe(true);
    expect(desk.session.export({ format: "csv", options }).text.split("\n")[0].split(",")).toHaveLength(700);
  });

  it("keeps the names and the form of the rows when a table is saved as JSON", () => {
    const ports = '{"hal":{"at":{"lat":61.20,"lon":-4.9},"depth":3},"mir":{"depth":5}}';
    const desk = new Desk(ports);
    desk.session.openTable({ source: 0, view: { sort: { key: "depth", down: true }, filters: {} } });
    expect(desk.session.tableText({ as: "json", hidden: ["at.lon"], delimiter: "," }).text).toBe('{\n  "mir": {\n    "depth": 5\n  },\n  "hal": {\n    "at": {\n      "lat": 61.20\n    },\n    "depth": 3\n  }\n}');
    expect(desk.session.tableText({ as: "lines", hidden: [], delimiter: "," }).text).toBe('{"name":"mir","depth":5}\n{"name":"hal","at":{"lat":61.20,"lon":-4.9},"depth":3}\n');
  });

  it("gives the values that were found as a list, also from JSON Lines", () => {
    const desk = new Desk('{"a":1.0}\n{"a":"\\ud800"}\n');
    desk.session.find({ typed: "$" });
    expect(desk.session.foundText({ as: "values" })).toBe('[\n  [\n    {\n      "a": 1.0\n    },\n    {\n      "a": "\\ud800"\n    }\n  ]\n]');
    desk.session.find({ typed: "$[*].a" });
    expect(desk.session.foundText({ as: "values" })).toBe('[\n  1.0,\n  "\\ud800"\n]');
    expect(desk.session.foundText({ as: "paths" })).toBe("$[0].a\n$[1].a");
  });

  it("turns a list into JSON Lines and back", () => {
    const desk = new Desk('[{"a":1},{"a":2}]');
    desk.session.change({ plan: desk.session.relist({ to: "lines" }).plan, version: 2 });
    expect(desk.session.whole()).toBe('{"a":1}\n{"a":2}\n');
    expect(desk.session.summary()).toMatchObject({ lines: true, values: 5, faultCount: 0 });
    desk.session.change({ plan: desk.session.relist({ to: "list" }).plan, version: 3 });
    expect(JSON.parse(desk.session.whole())).toEqual([{ a: 1 }, { a: 2 }]);
    expect(() => new Desk('{"a":1}').session.relist({ to: "lines" })).toThrow("Only a list");
  });

  it("checks against a schema and points at the value and at the rule", () => {
    const desk = new Desk(fleet);
    const schema = '{ "properties": { "ports": { "additionalProperties": { "properties": { "depth": { "minimum": 4 } } } } } }';
    const checked = desk.session.check({ schema });
    expect(checked).toMatchObject({ error: null, total: 1, faults: [{ rule: "minimum", path: ["ports", "hal", "depth"], line: 7, ruleOffset: schema.indexOf('"minimum"') }] });
    expect(desk.session.check({ schema: "{" })).toMatchObject({ error: { line: 1 } });
    expect(desk.session.check({ schema: "3" })).toMatchObject({ error: { offset: 0 } });
  });

  it("compares two texts and writes the patch", () => {
    const session = new Session();
    const result = session.compare({ left: fleet, right: fleet.replace("32", "36"), options: { full: false, byPosition: false } });
    expect(result).toMatchObject({ errors: [null, null], changed: 1, added: 0, removed: 0, changes: [{ path: ["boats", 1, "seats"] }] });
    expect(JSON.parse(session.patch())).toEqual([{ op: "replace", path: "/boats/1/seats", value: 36 }]);
    expect(result.lines).toBe(result.total + 1);
    expect(session.compareLines({ from: result.changes[0].line, to: result.changes[0].line + 2 })).toMatchObject([
      { kind: "removed", left: '"seats": 32', right: null },
      { kind: "added", left: null, right: '"seats": 36' },
    ]);
    expect(session.compareRows({ from: result.changes[0].row, to: result.changes[0].row + 1 })).toMatchObject([{ left: '"seats": 32', right: '"seats": 36' }]);
    expect(session.compare({ left: "{", right: "{}", options: { full: false, byPosition: false } }).errors).toMatchObject([{ line: 1 }, null]);
  });

  it("says when two documents only mean the same, and when a name hides a value", () => {
    const compare = (left: string, right: string) => new Session().compare({ left, right, options: { full: false, byPosition: false } });
    expect(compare("[1]", "[1]")).toMatchObject({ added: 0, removed: 0, changed: 0, exact: true, doubled: null });
    expect(compare('{"a":1,"a":2,"v":1.0,"z":-0}', '{"z":0,"v":1,"a":2}')).toMatchObject({ added: 0, removed: 0, changed: 0, exact: false, doubled: "a" });
    expect(compare('{"b":2}', '{"b":1,"b":1}')).toMatchObject({ changed: 1, exact: false, doubled: "b" });
  });

  it("shows both sides of a difference in full and marks the words that changed", () => {
    const session = new Session();
    const long = "Walk along the quay until the sheds end, then knock on the blue door. ".repeat(9).trim();
    const left = { note: long, crew: { name: "Kai", boats: ["Gull", "Tern"] }, gone: 1, same: { a: [1, 2] } };
    const right = { note: long.replace("blue", "red"), crew: { name: "Kai", boats: ["Gull", "Tern"] }, same: { a: [1, 2] }, fresh: { b: [true] } };
    const { changes } = session.compare({ left: JSON.stringify(left), right: JSON.stringify(right), options: { full: false, byPosition: false } });
    const lines = (whole: ReturnType<Session["compareWhole"]>, side: "left" | "right") => whole[side]?.lines.map(({ indent, tokens }) => " ".repeat(indent) + tokens.map(({ text }) => text).join("")) ?? null;
    const of = (name: string) => {
      const found = changes.find(({ path }) => path[0] === name);
      if (!found) throw new Error(name);
      return session.compareWhole(found);
    };
    const note = of("note");
    expect(lines(note, "left")).toEqual([`"note": ${JSON.stringify(long)}`]);
    expect(note.longest).toBe(long.length + 10);
    expect(note.part && lines(note, "left")?.[0].slice(note.part.from, note.part.left)).toBe("blue");
    expect(note.part && lines(note, "right")?.[0].slice(note.part.from, note.part.right)).toBe("red");
    // The row says the same.
    const [row] = session.compareRows({ from: changes[0].row, to: changes[0].row + 1 });
    expect(row.part).toEqual(note.part);
    expect(session.compareLines({ from: changes[0].line, to: changes[0].line + 2 }).map(({ part }) => part)).toEqual([note.part, note.part]);
    expect([lines(of("gone"), "left"), lines(of("gone"), "right")]).toEqual([['"gone": 1'], null]);
    expect(of("fresh")).toMatchObject({ left: null, part: null });
    // Something unchanged is folded into one row, and can be read here.
    const fold = session.compareRows({ from: 0, to: 99 }).find((one) => one.fold && one.left?.startsWith('"crew"'));
    expect(fold && lines(session.compareWhole({ left: fold.leftNode, right: fold.rightNode }), "right")?.join(" ")).toContain('"boats"');
    expect(new Session().compareWhole({ left: 0, right: 0 })).toEqual({ left: null, right: null, part: null, longest: 0 });
  });

  it("wraps the text in a JSON string and unwraps it again", () => {
    const desk = new Desk(fleet);
    const wrapped = desk.session.wrap({ how: "escape" });
    expect(new Desk(wrapped).session.wrap({ how: "unescape" })).toBe(fleet);
    expect(new Desk('{\\"a\\":\\"\\"}').session.wrap({ how: "unescape" })).toBe('{"a":""}');
    expect(() => new Desk("{}").session.wrap({ how: "unescape" })).toThrow("not an escaped");
  });
});

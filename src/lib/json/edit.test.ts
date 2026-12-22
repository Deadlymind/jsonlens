import { describe, expect, it } from "vitest";
import { freeName, indentUnit, planEdit, type Edit } from "./edit";
import { applyPatches, invertPatches, mapOffset, patchBetween } from "./patches";
import { childrenOf, isContainer, nameOf, nodeAtOffset, nodeAtPath, pathOf, readDocument, scan, valueOf } from "./scan";
import { dice, randomValue } from "./test-values";

const change = (text: string, make: (doc: ReturnType<typeof scan>) => Edit) => {
  const doc = readDocument(text);
  const plan = planEdit(doc, make(doc));
  const after = applyPatches(text, plan.patches);
  expect(applyPatches(after, invertPatches(text, plan.patches))).toBe(text);
  return after;
};
const at = (doc: ReturnType<typeof scan>, ...path: (string | number)[]) => nodeAtPath(doc, path);

const formatted = `{
  "boat": "Gull",
  "seats": 48,
  "crew": [
    "Ola",
    "Per"
  ],
  "size": { "m": 19.40 },
  "log": {}
}`;

describe("editing keeps the rest of the text as it is", () => {
  it("changes a value", () => {
    expect(change(formatted, (doc) => ({ do: "set", node: at(doc, "seats"), value: "50.0" }))).toBe(formatted.replace("48", "50.0"));
    expect(change(formatted, (doc) => ({ do: "set", node: at(doc, "boat"), value: '{"a":[1,{"b":2}]}' }))).toContain('  "boat": {\n    "a": [\n      1,\n      {\n        "b": 2\n      }\n    ]\n  },\n  "seats": 48');
    expect(() => change(formatted, (doc) => ({ do: "set", node: at(doc, "seats"), value: "fifty" }))).toThrow("text values must be wrapped");
  });

  it("renames, and refuses a name that is taken", () => {
    expect(change(formatted, (doc) => ({ do: "rename", node: at(doc, "seats"), name: 'the "seats"' }))).toBe(formatted.replace('"seats"', '"the \\"seats\\""'));
    expect(() => change(formatted, (doc) => ({ do: "rename", node: at(doc, "seats"), name: "boat" }))).toThrow("already has a value");
    expect(() => change(formatted, (doc) => ({ do: "rename", node: at(doc, "crew", 0), name: "x" }))).toThrow("inside an object");
  });

  it("changes a name and its value in one step", () => {
    expect(change(formatted, (doc) => ({ do: "change", node: at(doc, "seats"), name: "chairs", value: "[]" }))).toBe(formatted.replace('"seats": 48', '"chairs": []'));
    expect(change(formatted, (doc) => ({ do: "change", node: at(doc, "seats"), name: "seats", value: "49" }))).toBe(formatted.replace("48", "49"));
    expect(change(formatted, (doc) => ({ do: "change", node: at(doc, "crew", 0), name: null, value: "null" }))).toBe(formatted.replace('"Ola"', "null"));
    expect(() => change(formatted, (doc) => ({ do: "change", node: at(doc, "seats"), name: "boat", value: "1" }))).toThrow("already has a value");
  });

  it("removes the first, a middle, the last and the only one", () => {
    const list = "[ 1, 2,\n  3 ]";
    expect(change(list, () => ({ do: "remove", nodes: [1] }))).toBe("[ 2,\n  3 ]");
    expect(change(list, () => ({ do: "remove", nodes: [2] }))).toBe("[ 1, 3 ]");
    expect(change(list, () => ({ do: "remove", nodes: [3] }))).toBe("[ 1, 2 ]");
    expect(change(list, () => ({ do: "remove", nodes: [1, 3] }))).toBe("[ 2 ]");
    expect(change(list, () => ({ do: "remove", nodes: [1, 2, 3] }))).toBe("[]");
    expect(change(formatted, (doc) => ({ do: "remove", nodes: [at(doc, "crew"), at(doc, "crew", 1)] }))).toBe(formatted.replace('  "crew": [\n    "Ola",\n    "Per"\n  ],\n', ""));
    expect(() => change(list, () => ({ do: "remove", nodes: [0] }))).toThrow("whole document");
  });

  it("adds in the style of the neighbours", () => {
    expect(change(formatted, (doc) => ({ do: "add", parent: at(doc, "crew"), at: 2, name: null, value: '"Siv"' }))).toContain('    "Per",\n    "Siv"\n  ]');
    expect(change(formatted, (doc) => ({ do: "add", parent: at(doc, "crew"), at: 0, name: null, value: '"Siv"' }))).toContain('  "crew": [\n    "Siv",\n    "Ola"');
    expect(change(formatted, (doc) => ({ do: "add", parent: at(doc, "log"), at: 0, name: "day", value: "[1]" }))).toContain('  "log": {\n    "day": [\n      1\n    ]\n  }\n}');
    expect(change(formatted, (doc) => ({ do: "add", parent: at(doc, "size"), at: 1, name: "ft", value: "[1,2]" }))).toContain('"size": { "m": 19.40, "ft": [1, 2] }');
    expect(change('{"a":1}', () => ({ do: "add", parent: 0, at: 1, name: "b", value: '{"c": 2}' }))).toBe('{"a":1,"b":{"c":2}}');
    expect(change("[]", () => ({ do: "add", parent: 0, at: 0, name: null, value: "7" }))).toBe("[7]");
    expect(() => change(formatted, () => ({ do: "add", parent: 0, at: 0, name: "boat", value: "1" }))).toThrow("already has");
  });

  it("moves an entry and leaves commas and lines in place", () => {
    expect(change("[1,\n 2,  3]", () => ({ do: "move", node: 1, to: 2 }))).toBe("[2,\n 3,  1]");
    expect(change(formatted, (doc) => ({ do: "move", node: at(doc, "log"), to: 0 }))).toMatch(/^\{\n {2}"log": \{\},\n {2}"boat": "Gull",\n/);
  });

  it("doubles an entry under a free name", () => {
    expect(change('{"a": 1, "a_2": 2}', () => ({ do: "duplicate", node: 1 }))).toBe('{"a": 1, "a_3": 1, "a_2": 2}');
    expect(change("[1, 2]", () => ({ do: "duplicate", node: 2 }))).toBe("[1, 2, 2]");
    expect(freeName(scan('{"x":1}'), 0, "y")).toBe("y");
  });

  it("knows how the document is indented", () => {
    expect(indentUnit(scan(formatted))).toBe("  ");
    expect(indentUnit(scan('{\n\t"a": [\n\t\t1\n\t]\n}'))).toBe("\t");
    expect(indentUnit(scan('{\n    "a": 1\n}'))).toBe("    ");
    expect(indentUnit(scan('{"a":1}'))).toBe("");
  });
});

describe("editing a row of values", () => {
  const rows = '{"a":1}\n{"a":2}\n{"a":3}\n';
  it("keeps one value per line", () => {
    expect(change(rows, () => ({ do: "add", parent: 0, at: 3, name: null, value: '{\n "a": 4\n}' }))).toBe('{"a":1}\n{"a":2}\n{"a":3}\n{"a":4}\n');
    expect(change(rows, () => ({ do: "add", parent: 0, at: 0, name: null, value: "0" }))).toBe(`0\n${rows}`);
    expect(change(rows, (doc) => ({ do: "remove", nodes: [at(doc, 1)] }))).toBe('{"a":1}\n{"a":3}\n');
    expect(change(rows, (doc) => ({ do: "remove", nodes: [at(doc, 2)] }))).toBe('{"a":1}\n{"a":2}\n');
    expect(change(rows, (doc) => ({ do: "move", node: at(doc, 2), to: 0 }))).toBe('{"a":3}\n{"a":1}\n{"a":2}\n');
    expect(change(rows, (doc) => ({ do: "duplicate", node: at(doc, 0) }))).toBe(`{"a":1}\n${rows}`);
    expect(change(rows, (doc) => ({ do: "set", node: at(doc, 1), value: '{"b": [1, 2]}' }))).toBe('{"a":1}\n{"b":[1,2]}\n{"a":3}\n');
    expect(() => change(rows, () => ({ do: "set", node: 0, value: "1" }))).toThrow("one line at a time");
  });
});

describe("a thousand random edits", () => {
  it("do to the text what the same edits do to the value", () => {
    const roll = dice(23);
    const pick = <T,>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(roll() * list.length))];
    let done = 0;
    for (let round = 0; round < 3000; round++) {
      const value = randomValue(roll, 4);
      const text = JSON.stringify(value, null, pick([0, 2, "\t"]));
      const doc = scan(text);
      const node = Math.floor(roll() * doc.length);
      const path = pathOf(doc, node);
      const parent = doc.parent[node];
      const model = JSON.parse(text) as unknown;
      const reach = (steps: (string | number)[]) => steps.reduce<unknown>((inner, step) => (inner as Record<string, unknown>)[step], model);
      const entries = (inner: unknown) => (Array.isArray(inner) ? inner.map((item, k) => [k, item] as [string | number, unknown]) : Object.entries(inner as object));
      /** Rebuild an object from entries, keeping their order. */
      const refill = (target: unknown, list: [string | number, unknown][]) => {
        if (Array.isArray(target)) target.splice(0, target.length, ...list.map(([, item]) => item));
        else {
          for (const key of Object.keys(target as object)) delete (target as Record<string, unknown>)[key];
          for (const [key, item] of list) (target as Record<string, unknown>)[key] = item;
        }
      };
      let edit: Edit;
      const fresh = randomValue(roll, 2);
      const choice = pick(["set", "remove", "add", "move", "duplicate", "rename"] as const);
      if (choice === "add" && isContainer(doc, node)) {
        const target = reach(path);
        const place = Math.floor(roll() * (doc.count[node] + 1));
        const name = doc.kind[node] === 0 ? `new ${round}` : null;
        const list = entries(target);
        list.splice(place, 0, [name ?? 0, fresh]);
        refill(target, list);
        edit = { do: "add", parent: node, at: place, name, value: JSON.stringify(fresh, null, pick([0, 2])) };
      } else if (parent >= 0 && choice !== "add") {
        const target = reach(path.slice(0, -1));
        const list = entries(target);
        const order = doc.order[node];
        if (choice === "set") {
          list[order][1] = fresh;
          edit = { do: "set", node, value: JSON.stringify(fresh) };
        } else if (choice === "remove") {
          list.splice(order, 1);
          edit = { do: "remove", nodes: [node] };
        } else if (choice === "move") {
          const to = Math.floor(roll() * list.length);
          const [entry] = list.splice(order, 1);
          list.splice(to, 0, entry);
          edit = { do: "move", node, to };
        } else if (choice === "duplicate") {
          const name = nameOf(doc, node);
          list.splice(order + 1, 0, [name === null ? 0 : freeName(doc, parent, name), list[order][1]]);
          edit = { do: "duplicate", node };
        } else if (nameOf(doc, node) !== null) {
          list[order][0] = `renamed ${round}`;
          edit = { do: "rename", node, name: `renamed ${round}` };
        } else continue;
        refill(target, structuredClone(list));
      } else continue;
      const plan = planEdit(doc, edit);
      const after = applyPatches(text, plan.patches);
      const next = scan(after);
      expect(next.faults, `${JSON.stringify(edit)} in ${text} gives ${after}`).toEqual([]);
      // Order matters too, so compare the written form. Names that look like numbers are reordered by JavaScript itself.
      expect(valueOf(next, 0), `${JSON.stringify(edit)} in ${text}`).toEqual(JSON.parse(JSON.stringify(model)));
      expect(applyPatches(after, invertPatches(text, plan.patches))).toBe(text);
      if (edit.do !== "remove" && edit.do !== "set") {
        const chosen = nodeAtOffset(next, plan.select);
        if (edit.do === "add" || edit.do === "move") expect(next.order[chosen]).toBe(edit.do === "add" ? edit.at : edit.to);
        if (edit.do === "rename") expect(nameOf(next, chosen)).toBe(edit.name);
      }
      expect(childrenOf(next, 0).length).toBe(next.count[0]);
      done++;
    }
    expect(done).toBeGreaterThan(1000);
  });
});

describe("patches", () => {
  it("say where a character went", () => {
    const patches = [
      { from: 2, to: 4, insert: "" },
      { from: 6, to: 6, insert: "xyz" },
    ];
    expect([0, 1, 2, 3, 4, 5, 6, 9].map((offset) => mapOffset(patches, offset))).toEqual([0, 1, -1, -1, 2, 3, 7, 10]);
  });
  it("find the smallest difference and never split a character", () => {
    expect(patchBetween("abcdef", "abXdef")).toEqual({ from: 2, to: 3, insert: "X" });
    expect(patchBetween("same", "same")).toBeNull();
    expect(patchBetween("aa", "aaa")).toEqual({ from: 2, to: 2, insert: "a" });
    const before = "x😀y";
    const after = "x😁y";
    const patch = patchBetween(before, after);
    expect(patch).toEqual({ from: 1, to: 3, insert: "😁" });
    expect(applyPatches(before, patch ? [patch] : [])).toBe(after);
  });
});

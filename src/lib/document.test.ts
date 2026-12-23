import { describe, expect, it } from "vitest";
import { JsonDocument, type Change } from "./document";
import { applyPatches } from "./json/patches";
import { ferry } from "./samples";

const text = '{\n  "a": 1,\n  "b": [1, 2],\n  "c": { "d": "x" }\n}';

/** A document and a second copy of its text that only hears about the patches, as the editor does. */
function open(from = text) {
  const doc = new JsonDocument();
  doc.load(from, { name: "a.json", label: "Open", fresh: true });
  let copy = from;
  const heard: Change["origin"][] = [];
  doc.watch(({ patches, origin }) => {
    copy = applyPatches(copy, patches);
    heard.push(origin);
  });
  return { doc, copy: () => copy, heard };
}
const state = (doc: JsonDocument) => doc.snapshot();

describe("the open document", () => {
  it("is there before anything is drawn", () => {
    const doc = new JsonDocument().begin(ferry(), { name: "ferry.json" }, ["lostProperty", 1]);
    expect(state(doc)).toMatchObject({ name: "ferry.json", reading: false, touched: false, undo: null, selection: { path: ["lostProperty", 1] } });
    expect(state(doc).rows).toBeGreaterThan(15);
  });

  it("selects one value for every view", async () => {
    const { doc } = open();
    await doc.settled();
    await doc.select({ path: ["c", "d"] }, "path");
    expect(state(doc).selection).toMatchObject({ path: ["c", "d"], words: "x", row: 6 });
    await doc.select({ offset: text.indexOf('"b"') }, "text");
    expect(state(doc).selection?.path).toEqual(["b"]);
    // Opening it was the first choice.
    expect(state(doc).chosen).toEqual({ by: "text", count: 3 });
  });

  it("changes a value, takes it back and does it again, for the text and for the editor", async () => {
    const { doc, copy } = open();
    await doc.select({ path: ["a"] }, "tree");
    await doc.edit((node) => ({ do: "set", node, value: '"one"' }), { origin: "tree", label: "Change a value" });
    expect(doc.text).toBe(text.replace(" 1,", ' "one",'));
    expect(state(doc)).toMatchObject({ undo: "Change a value", redo: null, touched: true, selection: { path: ["a"], words: "one" } });
    expect(doc.undo()).toBe("Change a value");
    await doc.settled();
    expect(doc.text).toBe(text);
    expect(state(doc)).toMatchObject({ undo: null, redo: "Change a value", selection: { raw: "1" } });
    doc.redo();
    await doc.settled();
    expect(state(doc).selection?.words).toBe("one");
    expect(copy()).toBe(doc.text);
  });

  it("joins typing into one step, and starts a new one somewhere else", async () => {
    const { doc, copy } = open("[]");
    const type = (from: number, to: number, insert: string) => doc.apply([{ from, to, insert }], { origin: "text", label: "Type", key: "typing", select: from + insert.length });
    type(1, 1, "1");
    type(2, 2, "2");
    type(3, 3, "3");
    // Backspace, then a bigger selection that reaches over the start of what was typed.
    type(3, 4, "");
    type(0, 2, "[9");
    expect(doc.text).toBe("[92]");
    expect(doc.undo()).toBe("Type");
    expect(doc.text).toBe("[]");
    doc.redo();
    expect(doc.text).toBe("[92]");
    type(4, 4, " ");
    expect(doc.undo()).toBe("Type");
    expect(doc.text).toBe("[92]");
    await doc.settled();
    expect(copy()).toBe(doc.text);
  });

  it("survives a thousand random changes and every step back", async () => {
    const { doc, copy } = open(ferry());
    const texts = [doc.text];
    let seed = 7;
    const roll = (below: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return Math.floor((seed / 4294967296) * below);
    };
    for (let k = 0; k < 300; k++) {
      const from = roll(doc.text.length);
      const to = Math.min(doc.text.length, from + roll(6));
      doc.apply([{ from, to, insert: "x".repeat(roll(4)) }], { origin: "text", label: "Type" });
      texts.push(doc.text);
      if (roll(5) === 0) {
        texts.pop();
        doc.undo();
        expect(doc.text).toBe(texts.at(-1));
      }
    }
    while (texts.length > 1) {
      texts.pop();
      doc.undo();
      expect(doc.text).toBe(texts.at(-1));
    }
    expect(state(doc).undo).toBeNull();
    expect(copy()).toBe(doc.text);
    await doc.settled();
    expect(state(doc).summary?.faultCount).toBe(0);
  });

  it("opens another text with the old one a step away, name included", async () => {
    const { doc } = open();
    doc.load("[1]\r\n", { name: "b.json", label: "Open b.json" });
    await doc.settled();
    expect(state(doc)).toMatchObject({ name: "b.json", undo: "Open b.json", summary: { values: 2 } });
    expect(doc.text).toBe("[1]\n");
    expect(doc.fileText()).toBe("[1]\r\n");
    doc.undo();
    await doc.settled();
    expect(state(doc)).toMatchObject({ name: "a.json", summary: { values: 7 } });
    expect(doc.fileText()).toBe(text);
  });

  it("keeps the selected value when the whole text gets another layout", async () => {
    const { doc } = open();
    await doc.select({ path: ["c", "d"] }, "tree");
    expect(await doc.reformat("min", false, "Minify")).toBe(true);
    expect(doc.text).toBe('{"a":1,"b":[1,2],"c":{"d":"x"}}');
    expect(state(doc).selection?.path).toEqual(["c", "d"]);
    expect(await doc.reformat("min", false, "Minify")).toBe(false);
    doc.undo();
    expect(doc.text).toBe(text);
  });

  it("mends, and names what it did", async () => {
    const { doc } = open("{a: 1,}");
    await doc.settled();
    expect(state(doc).summary?.faults[0]).toMatchObject({ line: 1, column: 2 });
    const fixes = await doc.mend("Mend");
    expect(fixes.map((fix) => fix.what)).toEqual(["added quotes around property names", "removed trailing commas"]);
    expect(doc.text).toBe('{"a": 1}');
    expect(state(doc).summary?.faultCount).toBe(0);
  });

  it("finds words again after a change", async () => {
    const { doc } = open();
    await doc.settled();
    await doc.find("1");
    expect(state(doc).finding).toMatchObject({ typed: "1", result: { total: 2 }, at: -1 });
    expect((await doc.step(1))?.path).toEqual(["a"]);
    expect((await doc.step(1))?.path).toEqual(["b", 0]);
    expect(state(doc).finding?.at).toBe(1);
    await doc.edit((node) => ({ do: "remove", nodes: [node] }), { origin: "tree", label: "Remove" });
    expect(state(doc).finding).toMatchObject({ result: { total: 1 } });
    await doc.find("");
    expect(state(doc).finding).toBeNull();
  });

  it("follows a value that was clicked before the last change arrived", async () => {
    const { doc } = open();
    await doc.settled();
    const { version } = state(doc);
    const start = text.indexOf('"c"');
    doc.apply([{ from: text.indexOf("1"), to: text.indexOf("1") + 1, insert: "1000" }], { origin: "text", label: "Type" });
    await doc.select({ node: 5, start, version }, "tree");
    expect(state(doc).selection?.path).toEqual(["c"]);
  });

  it("waits for a pause before it calls half a word a fault", async () => {
    const doc = new JsonDocument().begin('{"a":1}', { name: "a.json" }, ["a"]);
    const type = (from: number, to: number, insert: string) => doc.apply([{ from, to, insert }], { origin: "text", label: "Typing", key: "typing", select: from + insert.length });
    type(5, 6, "");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(doc.snapshot()).toMatchObject({ reading: true, summary: { faultCount: 0 } });
    type(5, 5, "2");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(doc.snapshot()).toMatchObject({ reading: false, summary: { faultCount: 0 }, selection: { raw: "2" } });
    // Whoever needs to know now does not have to wait.
    type(5, 6, "");
    await doc.settled();
    expect(doc.snapshot()).toMatchObject({ reading: false, summary: { faultCount: 1 } });
  });

  it("tells who moved the selection, also after a step back", async () => {
    const doc = new JsonDocument().begin('{"a":1,"b":[1,2]}', { name: "a.json" }, ["a"]);
    const { count } = doc.snapshot().chosen;
    await doc.edit((node) => ({ do: "set", node, value: "7" }), { origin: "tree", label: "Change a value" });
    expect(doc.snapshot().chosen).toEqual({ by: "tree", count: count + 1 });
    doc.undo();
    await doc.settled();
    expect(doc.snapshot().chosen).toEqual({ by: "history", count: count + 2 });
    await doc.reformat("2", false, "Format");
    expect(doc.snapshot()).toMatchObject({ chosen: { by: "tool", count: count + 3 }, selection: { path: ["a"] } });
  });

  it("starts at the first match, wherever the selection is", async () => {
    const doc = new JsonDocument().begin('["x",{"y":"x"},"x"]', { name: "a.json" }, [2]);
    await doc.find("x");
    expect((await doc.step(1, true))?.path).toEqual([0]);
    expect((await doc.step(-1))?.path).toEqual([2]);
  });

  it("does not take a sample for somebody's work until it is changed", async () => {
    const { doc } = open();
    doc.load("[1]", { name: "sample.json", label: "Open sample.json", sample: true });
    expect(state(doc).touched).toBe(false);
    doc.undo();
    expect(doc.text).toBe(text);
    doc.redo();
    await doc.select({ path: [0] }, "tree");
    await doc.edit((node) => ({ do: "set", node, value: "2" }), { origin: "tree", label: "Change a value" });
    expect(state(doc).touched).toBe(true);
  });

  it("knows the text a document was opened with, also after steps back and forward", async () => {
    const { doc } = open();
    await doc.select({ path: ["a"] }, "tree");
    await doc.edit((node) => ({ do: "set", node, value: "2" }), { origin: "tree", label: "Change a value" });
    expect(doc.meta.opened).toBe(text);
    doc.load("[1]", { name: "b.json", label: "Open b.json" });
    expect(doc.meta.opened).toBe("[1]");
    doc.undo();
    expect(doc.meta.opened).toBe(text);
    doc.redo();
    expect(doc.meta.opened).toBe("[1]");
  });

  it("says when a change takes long, without a gap until the changed text has been read", async () => {
    const { doc } = open();
    await doc.settled();
    const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
    const said: (string | null)[] = [];
    doc.subscribe(() => said.push(state(doc).slow));
    const work = doc.working(() => pause(380));
    expect(state(doc).slow).toBeNull();
    await pause(340);
    expect(state(doc).slow).toBe("changing");
    await work;
    doc.apply([{ from: 0, to: text.length, insert: "[1]" }], { origin: "tool", label: "Format" });
    expect(state(doc)).toMatchObject({ slow: "changing", reading: true });
    await doc.settled();
    expect(said).toEqual(["changing", "changing", null]);
    // Work that changes nothing in the end is over as well.
    const idle = doc.working(() => pause(320));
    await idle;
    expect(state(doc).slow).toBe("changing");
    await pause(5);
    expect(state(doc).slow).toBeNull();
  });

  it("takes another name without a step back", () => {
    const doc = new JsonDocument().begin("[1]", { name: "a.json" }, []);
    doc.rename("b.json");
    expect(doc.snapshot()).toMatchObject({ name: "b.json", undo: null, touched: true });
  });
});

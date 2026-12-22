import { describe, expect, it } from "vitest";
import { compareDocuments, hashDocument, patchSteps, patchText } from "./diff";
import { toDotPath, toJsonPath, toPointer } from "./paths";
import { scan } from "./scan";
import { dice, randomValue } from "./test-values";

const plain = { full: false, byPosition: false };
const compare = (a: unknown, b: unknown, options = plain) => compareDocuments(scan(JSON.stringify(a)), scan(JSON.stringify(b)), options);
const shown = (result: ReturnType<typeof compare>) => result.changes.map((change) => `${change.kind} ${toJsonPath(change.path)}`);

/** A plain reading of RFC 6902, to check the patches with. */
function apply(document: unknown, patch: { op: string; path: string; value?: unknown }[]): unknown {
  let root = structuredClone(document);
  for (const { op, path, value } of patch) {
    const keys = path.split("/").slice(1).map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"));
    if (!keys.length) {
      root = value;
      continue;
    }
    const last = keys.pop() as string;
    const target = keys.reduce<unknown>((inner, key) => (inner as Record<string, unknown>)[key], root);
    if (Array.isArray(target)) target.splice(Number(last), op === "add" ? 0 : 1, ...(op === "remove" ? [] : [value]));
    else if (op === "remove") delete (target as Record<string, unknown>)[last];
    else Object.defineProperty(target, last, { value, enumerable: true, writable: true, configurable: true });
  }
  return root;
}

describe("comparing two documents", () => {
  it("does not mind spacing, the order of names or how a number is written", () => {
    const left = scan('{"a":1.0,"b":{"x":[1,2],"y":"é"}}');
    const right = scan('{\n "b": {"y": "\\u00e9", "x": [1, 2e0]},\n "a": 1\n}');
    expect(compareDocuments(left, right, plain)).toMatchObject({ added: 0, removed: 0, changed: 0 });
    expect(hashDocument(left).a[0]).toBe(hashDocument(right).a[0]);
  });

  it("tells long numbers apart", () => {
    const result = compareDocuments(scan('{"id":12345678901234567890}'), scan('{"id":12345678901234567891}'), plain);
    expect(result.changed).toBe(1);
    expect(result.rows[1]).toMatchObject({ left: '"id": 12345678901234567890', right: '"id": 12345678901234567891', kind: "changed" });
  });

  it("sees one new item at the start as one new item", () => {
    const boats = [{ id: 1, n: "Gull" }, { id: 2, n: "Auk" }, { id: 3, n: "Tern" }];
    expect(shown(compare(boats, [{ id: 0, n: "Skua" }, ...boats]))).toEqual(["added $[0]"]);
    expect(compare(boats, [{ id: 0, n: "Skua" }, ...boats], { full: false, byPosition: true }).changed).toBeGreaterThan(4);
    expect(shown(compare(["a", "b", "c", "d"], ["a", "c", "d"]))).toEqual(["removed $[1]"]);
  });

  it("follows an item by its id even when it changed and its neighbours are gone", () => {
    const before = [{ id: 1, seats: 4 }, { id: 2, seats: 5 }, { id: 3, seats: 6 }];
    const after = [{ id: 3, seats: 7 }, { id: 4, seats: 1 }];
    expect(shown(compare(before, after))).toEqual(["removed $[0]", "removed $[1]", "changed $[2].seats", "added $[1]"]);
  });

  it("puts a new member where it stands on the right", () => {
    const result = compare({ a: 1, c: 3 }, { a: 1, b: 2, c: 3 });
    expect(result.rows.map((row) => row.right)).toEqual(["{", '"a": 1', '"b": 2', '"c": 3', "}"]);
  });

  it("folds what is the same, or writes it out", () => {
    const value = { same: { x: 1, y: [1, 2] }, other: 1 };
    const folded = compare(value, { ...value, other: 2 });
    expect(folded.rows[1]).toMatchObject({ kind: "same", left: '"same": ', fold: { count: 2, list: false } });
    expect(compare(value, { ...value, other: 2 }, { full: true, byPosition: false }).rows.length).toBeGreaterThan(folded.rows.length + 4);
  });

  it("compares lists of thousands quickly, with changes far apart", () => {
    const list = Array.from({ length: 20_000 }, (_, id) => ({ word: `w${id}`, n: id % 7 }));
    const other = list.filter((_, k) => k !== 100).map((item, k) => (k === 15_000 ? { ...item, n: 99 } : item));
    other.splice(9000, 0, { word: "new", n: 0 });
    const result = compare(list, other);
    expect([result.added, result.removed, result.changed]).toEqual([1, 1, 1]);
  });
});

describe("JSON Patch", () => {
  it("turns one document into the other", () => {
    const roll = dice(77);
    for (let k = 0; k < 1500; k++) {
      const a = randomValue(roll, 4);
      // Half of the time a slightly changed copy, so that most of it stays the same.
      let b = randomValue(roll, 4);
      if (k % 2 && a !== null && typeof a === "object") {
        b = structuredClone(a);
        const inner = b as Record<string, unknown>;
        const keys = Object.keys(inner);
        if (Array.isArray(b)) b.splice(Math.floor(roll() * b.length), k % 3, randomValue(roll, 2));
        else if (keys.length) inner[keys[Math.floor(roll() * keys.length)]] = randomValue(roll, 2);
      }
      for (const byPosition of [false, true]) {
        const steps = patchSteps(scan(JSON.stringify(a)), scan(JSON.stringify(b)), { byPosition });
        const patch = JSON.parse(patchText(steps)) as { op: string; path: string; value?: unknown }[];
        expect(apply(a, patch), `${JSON.stringify(a)} to ${JSON.stringify(b)}: ${JSON.stringify(patch)}`).toEqual(JSON.parse(JSON.stringify(b)));
        // One step per change, in the same order.
        const result = compareDocuments(scan(JSON.stringify(a)), scan(JSON.stringify(b)), { full: false, byPosition });
        expect(steps.map((step) => ({ add: "added", remove: "removed", replace: "changed" })[step.op])).toEqual(result.changes.map((change) => change.kind));
      }
    }
  });
  it("writes paths as pointers", () => {
    expect(patchText(patchSteps(scan('{"a/b":{"m~n":1}}'), scan('{"a/b":{"m~n":1.50}}'), { byPosition: false }))).toBe('[\n  { "op": "replace", "path": "/a~1b/m~0n", "value": 1.50 }\n]');
    expect(patchText([])).toBe("[]");
    expect([toDotPath(["a", 0, "b c"]), toJsonPath(["a", 0, "it's"]), toPointer(["a/b", 0])]).toEqual(['a[0]["b c"]', "$.a[0]['it\\'s']", "/a~1b/0"]);
  });
});

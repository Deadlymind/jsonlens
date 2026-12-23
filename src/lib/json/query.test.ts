import { describe, expect, it } from "vitest";
import { pathOf, rawOf, scan, valueOf } from "./scan";
import { compareNumbers, equalNodes, looksLikePath, query, QueryError } from "./query";
import { search, nextFound } from "./search";
import { toJsonPath } from "./paths";

const shop = scan(
  JSON.stringify({
    items: [
      { sku: "A", price: 10, tags: ["wet", "cold"], size: { h: 1 } },
      { sku: "B", price: 25.5, tags: [], note: null },
      { sku: "C", price: 25.5, tags: ["dry"], "odd name": true },
    ],
    limit: 20,
    owner: { name: "Ola", items: "none" },
  }),
);
const ask = (expression: string, doc = shop) => Array.from(query(doc, expression).nodes, (node) => valueOf(doc, node));
const paths = (expression: string, doc = shop) => Array.from(query(doc, expression).nodes, (node) => toJsonPath(pathOf(doc, node)));

describe("asking by path", () => {
  it("follows names, positions, slices and wildcards", () => {
    expect(ask("$")).toHaveLength(1);
    expect(ask("$.items[0].sku")).toEqual(["A"]);
    expect(ask("$.items[-1].sku")).toEqual(["C"]);
    expect(ask("$.items[0:2].sku")).toEqual(["A", "B"]);
    expect(ask("$.items[::-1].sku")).toEqual(["C", "B", "A"]);
    expect(ask("$.items[0,2]['sku']")).toEqual(["A", "C"]);
    expect(ask("$.items[*].tags[*]")).toEqual(["wet", "cold", "dry"]);
    expect(ask("$.items[2]['odd name']")).toEqual([true]);
    expect(ask("items[1].sku")).toEqual(["B"]);
    expect(ask("$.nope")).toEqual([]);
  });

  it("searches at any depth, in reading order", () => {
    expect(paths("$..items")).toEqual(["$.items", "$.owner.items"]);
    expect(ask("$..price")).toEqual([10, 25.5, 25.5]);
    expect(ask("$..h")).toEqual([1]);
  });

  it("filters", () => {
    expect(ask("$.items[?(@.price > 20)].sku")).toEqual(["B", "C"]);
    expect(ask("$.items[?@.price > $.limit].sku")).toEqual(["B", "C"]);
    expect(ask("$.items[?(@.size)].sku")).toEqual(["A"]);
    expect(ask("$.items[?(!@.size)].sku")).toEqual(["B", "C"]);
    expect(ask("$.items[?(@.tags[*] == 'cold')].sku")).toEqual(["A"]);
    expect(ask("$.items[?(@.price == 25.5 && @.note == null)].sku")).toEqual(["B"]);
    expect(ask("$.items[?(@.sku =~ /^[ab]$/i)].sku")).toEqual(["A", "B"]);
    expect(ask("$.items[?length(@.tags) > 1].sku")).toEqual(["A"]);
    expect(ask("$.items[?count(@.tags[*]) == 0].sku")).toEqual(["B"]);
    expect(ask("$.items[?match(@.sku, '[A-B]')].sku")).toEqual(["A", "B"]);
    expect(ask("$.items[?(@.tags.length == 1)].sku")).toEqual(["C"]);
  });

  it('knows that "<=" and ">=" hold for equal values of any kind', () => {
    expect(ask("$.items[?(@.note <= null)].sku")).toEqual(["B"]);
    expect(ask("$.items[?(@.nope >= @.neither)].sku")).toEqual(["A", "B", "C"]);
    expect(ask("$.items[?(@.note < null)].sku")).toEqual([]);
  });

  it("tells long numbers apart", () => {
    const doc = scan('[{"id":12345678901234567890},{"id":12345678901234567891}]');
    expect(query(doc, "$[?(@.id == $[1].id)]").nodes).toHaveLength(1);
    expect(rawOf(doc, query(doc, "$[?(@.id > $[0].id)].id").nodes[0])).toBe("12345678901234567891");
    const raws = (expression: string, numbers: string) => {
      const list = scan(`[${numbers}]`);
      return Array.from(query(list, expression).nodes, (node) => rawOf(list, node));
    };
    // Also when the number stands in the question itself.
    const ids = "12345678901234567889,12345678901234567890,12345678901234567891,12345678901234567892,12345678901234567893";
    expect(raws("$[?(@ == 12345678901234567890)]", ids)).toEqual(["12345678901234567890"]);
    expect(raws("$[?(@ > 12345678901234567890)]", ids)).toEqual(["12345678901234567891", "12345678901234567892", "12345678901234567893"]);
    expect(raws("$[?(@ == 1e400)]", "1e400,2e400,10e399")).toEqual(["1e400", "10e399"]);
    expect(raws("$[?(@ == 1)]", "1,1.0,10e-1,1.0000000000000000001,-1")).toEqual(["1", "1.0", "10e-1"]);
  });

  it("finds names with dots, quotes, spaces and without any letters", () => {
    const names = ["a.b", "a'b", 'a"b', "a b", "", " ", "0", "$", "@", "*", "..", "[0]", "\\", "\n", "é", "😀", "__proto__", "length", "\ud800"];
    const doc = scan(`{${names.map((name, k) => `${JSON.stringify(name)}:{"n":${k}}`).join(",")}}`);
    names.forEach((name, k) => {
      const path = toJsonPath([name, "n"]);
      expect([name, ask(path, doc)]).toEqual([name, [k]]);
    });
  });

  it("answers how many", () => {
    expect(query(shop, "$.items.length").computed).toEqual([3]);
    expect(query(shop, "$.items.length").nodes).toHaveLength(0);
  });

  it("says where an expression goes wrong", () => {
    const wrong = (expression: string) => {
      try {
        query(shop, expression);
      } catch (error) {
        if (error instanceof QueryError) return [error.message, error.position];
      }
      return null;
    };
    expect(wrong("$.items[")).toEqual(['Missing closing "]"', 8]);
    expect(wrong("$.items[?(@.price = 3)]")).toEqual(['Use "==" to compare', 18]);
    expect(wrong("$.items[?(@.sku == A)]")).toEqual(['Unexpected "A". Strings need quotes inside a filter', 19]);
    expect(wrong("$.items[::0]")).toEqual(["A slice step cannot be 0", 8]);
    expect(wrong("$..")).toEqual(["Expected a property name", 3]);
    expect(wrong("$.items[?foo(@)]")).toEqual(["Unknown function foo()", 9]);
    expect(wrong("$ x")).toEqual(['Unexpected "x"', 2]);
    expect(looksLikePath(" $.a")).toBe(true);
    expect(looksLikePath("price $5")).toBe(false);
  });
});

describe("comparing", () => {
  it("compares written numbers without rounding", () => {
    expect(compareNumbers("1.0", "1")).toBe(0);
    expect(compareNumbers("1e2", "100")).toBe(0);
    expect(compareNumbers("-0", "0")).toBe(0);
    expect(compareNumbers("0.10000000000000000001", "0.1")).toBe(1);
    expect(compareNumbers("-12345678901234567891", "-12345678901234567890")).toBe(-1);
    expect(compareNumbers("2", "10")).toBe(-1);
  });
  it("ignores the order of names and the way a text is written", () => {
    const a = scan('{"x":[1,{"é":"a/b"}],"y":2.50}');
    const b = scan('{"y":2.5,"x":[1.0,{"\\u00e9":"a\\/b"}]}');
    expect(equalNodes(a, 0, b, 0)).toBe(true);
    expect(equalNodes(a, 0, scan('{"y":2.5,"x":[1.0,{"e":"a/b"}]}'), 0)).toBe(false);
  });
});

describe("finding words", () => {
  const doc = scan('{\n  "Harbour": "old harbour",\n  "n": 1250,\n  "list": ["HARBOUR wall", true, "caf\\u00e9"],\n  "caf\\u00e9": {"deep": null}\n}');
  const found = (words: string) => Array.from(search(doc, words).nodes, (node) => toJsonPath(pathOf(doc, node)));
  it("looks into names and values, whatever the case, each value once", () => {
    expect(found("harbour")).toEqual(["$.Harbour", "$.list[0]"]);
    expect(search(doc, "harbour").total).toBe(2);
    expect(found("125")).toEqual(["$.n"]);
    expect(found("true")).toEqual(["$.list[1]"]);
    expect(found("NULL")).toEqual(["$['café'].deep"]);
  });
  it("sees through escapes and never matches brackets or spacing", () => {
    expect(found("café")).toEqual(["$.list[2]", "$['café']"]);
    expect(found('": "')).toEqual([]);
    expect(found("{")).toEqual([]);
    expect(found("u00e9")).toEqual([]);
    expect(found("")).toEqual([]);
  });
  it("goes on from where the reader is", () => {
    const nodes = Int32Array.from([3, 9, 20]);
    expect([nextFound(nodes, 0), nextFound(nodes, 9), nextFound(nodes, 10), nextFound(nodes, 21), nextFound(new Int32Array(0), 2)]).toEqual([0, 1, 2, 0, -1]);
  });
});

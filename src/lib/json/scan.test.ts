import { describe, expect, it } from "vitest";
import { findJsonError, locate, nameOf, nodeAtOffset, nodeAtPath, pathOf, rawOf, readDocument, repeatedNames, scan, valueOf } from "./scan";
import { dice, randomValue } from "./test-values";

describe("reading a text", () => {
  it("accepts and refuses exactly what JSON.parse accepts and refuses", () => {
    const roll = dice(11);
    const typed = [",", "]", "}", ":", '"', "'", "x", "0", "-", ".", "\n", "\\", "/", "t", " "];
    for (let k = 0; k < 1500; k++) {
      const value = randomValue(roll);
      const text = JSON.stringify(value, null, k % 3 ? 2 : 0);
      expect(scan(text).faults, text).toEqual([]);
      const at = Math.floor(roll() * text.length);
      const broken = k % 2 ? text.slice(0, at) + typed[k % typed.length] + text.slice(at) : text.slice(0, at) + text.slice(at + 1);
      let good = true;
      try {
        JSON.parse(broken);
      } catch {
        good = false;
      }
      expect(scan(broken).faults.length === 0, broken).toBe(good);
    }
  });

  it("weighs every entry as it would be written without spacing", () => {
    const roll = dice(5);
    for (let k = 0; k < 400; k++) {
      const value = randomValue(roll);
      const doc = scan(JSON.stringify(value, null, 2));
      expect(doc.bytes[0]).toBe(new TextEncoder().encode(JSON.stringify(value)).length);
      expect(doc.size[0]).toBe(doc.length);
    }
  });

  it("finds every value again by its path and by its place in the text", () => {
    const doc = scan('{ "a": [1, {"b c": null}], "d\\"": "x", "e": {} }');
    for (let node = 0; node < doc.length; node++) {
      expect(nodeAtPath(doc, pathOf(doc, node))).toBe(node);
      expect(nodeAtOffset(doc, doc.start[node])).toBe(node);
    }
    expect(pathOf(doc, nodeAtPath(doc, ["a", 1, "b c"]))).toEqual(["a", 1, "b c"]);
    expect(nameOf(doc, nodeAtPath(doc, ['d"']))).toBe('d"');
    expect(nodeAtPath(doc, ["a", 7])).toBe(-1);
    expect(nodeAtPath(doc, ["nope"])).toBe(-1);
    // The space between two entries belongs to the object around them.
    expect(nodeAtOffset(doc, 1)).toBe(0);
  });

  it("keeps numbers as written", () => {
    const doc = scan("[12345678901234567890, 1.0, 1e3, -0]");
    expect([1, 2, 3, 4].map((node) => rawOf(doc, node))).toEqual(["12345678901234567890", "1.0", "1e3", "-0"]);
  });

  it("does not mind depth", () => {
    const deep = "[".repeat(200_000) + "]".repeat(200_000);
    const doc = scan(deep);
    expect(doc.faults).toEqual([]);
    expect(doc.depth).toBe(200_000);
  });

  it("notices names that occur twice", () => {
    const doc = scan('{"a":1,"b":2,"a":3,"c":{"x":1,"\\u0078":2}}');
    expect(repeatedNames(doc).map((entry) => entry.name)).toEqual(["a", "x"]);
    expect(rawOf(doc, nodeAtPath(doc, ["a"]))).toBe("3");
  });
});

describe("a broken text", () => {
  it("says what is wrong and where", () => {
    const cases: [string, string, number][] = [
      ["", "The document is empty", 0],
      ['{"a": 1,}', 'Trailing comma: remove the comma before "}"', 7],
      ["[1, 2,\n]", 'Trailing comma: remove the comma before "]"', 5],
      ['{"a" 1}', 'Expected ":" after the property name but found "1"', 5],
      ['{"a": 1 "b": 2}', "Missing comma between properties", 8],
      ["[1 2]", "Missing comma between array items", 3],
      ["{a: 1}", "Property names must be wrapped in double quotes", 1],
      ["['a']", "Strings must use double quotes, not single quotes", 1],
      ['["a', "Unterminated string: the closing double quote is missing", 1],
      ['["a\n"]', "Unterminated string: a string cannot contain a raw line break (use \\n)", 1],
      ['["\\x"]', "Invalid escape sequence \\x inside a string", 2],
      ["[01]", "Numbers cannot have leading zeros", 1],
      ["[1.]", "A decimal point must be followed by a digit", 3],
      ["[1e]", "An exponent must be followed by a digit", 3],
      ["[.5]", "Numbers cannot start with a decimal point (write 0.5, not .5)", 1],
      ["[1, 2", 'Unclosed array: a closing "]" is missing', 0],
      ['{"a": {"b": 1}', 'Unclosed object: a closing "}" is missing', 0],
      ['{"a":', "Unexpected end of the document: a value is missing", 5],
      ["[ture]", "Unexpected token: did you mean true?", 1],
      ["[NULL]", "Unexpected token: did you mean null?", 1],
      ["[test]", "Unexpected test: text values must be wrapped in double quotes", 1],
      ["[None]", "None is not valid JSON (use true, false, null or a number)", 1],
      ["[1] // end", "Comments are not allowed in JSON", 4],
      ["{} x", 'Unexpected "x" after the end of the JSON value', 3],
    ];
    for (const [text, message, offset] of cases) {
      const found = findJsonError(text);
      expect(found?.message, text).toBe(message);
      expect(found?.offset, text).toBe(offset);
    }
  });

  it("still has everything before the fault", () => {
    const text = '{"boats": [{"name": "Gull"}, {"name": Tern}], "fares": 3}';
    const doc = scan(text);
    expect(doc.faults).toHaveLength(1);
    expect(doc.read).toBe(text.indexOf("Tern"));
    expect(pathOf(doc, doc.length - 1)).toEqual(["boats", 1]);
    expect(rawOf(doc, nodeAtPath(doc, ["boats", 0, "name"]))).toBe('"Gull"');
    expect(doc.size[0]).toBe(doc.length);
  });

  it("counts lines and columns", () => {
    expect(locate("a\nbc\n\nd", 0)).toEqual({ line: 1, column: 1 });
    expect(locate("a\nbc\n\nd", 3)).toEqual({ line: 2, column: 2 });
    expect(locate("a\nbc\n\nd", 6)).toEqual({ line: 4, column: 1 });
  });
});

describe("a row of values", () => {
  it("is read as a list", () => {
    const doc = readDocument('{"a":1}\n{"a":2}\n\n{"a":3}\n');
    expect(doc.lines).toBe(true);
    expect(doc.count[0]).toBe(3);
    expect(valueOf(doc, 0)).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(pathOf(doc, nodeAtPath(doc, [2, "a"]))).toEqual([2, "a"]);
  });

  it("goes on after a broken line and reports each one", () => {
    const doc = readDocument('{"a":1}\n{"a":}\n{"a":3}\n{"a":4}\n{"a":5}\n[1,2\n{"a":7}', "lines");
    expect(doc.count[0]).toBe(5);
    expect(doc.faults.map((fault) => fault.line)).toEqual([2, 6]);
    expect([doc.objects, doc.arrays]).toEqual([5, 1]);
  });

  it("is not assumed when only something small is left over", () => {
    expect(readDocument('{"a":1}}').lines).toBe(false);
    expect(readDocument("12 boats").lines).toBe(false);
    expect(readDocument('{"a":1}', "lines").lines).toBe(true);
  });
});

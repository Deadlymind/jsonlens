import { describe, expect, it } from "vitest";
import { mend, mendLines, MendError } from "./mend";
import { applyPatches } from "./patches";
import { scan } from "./scan";
import { dice, randomValue } from "./test-values";

const mended = (text: string) => {
  const result = mend(text);
  expect(applyPatches(text, result.patches)).toBe(result.text);
  expect(scan(result.text).faults).toEqual([]);
  return result.text;
};
const what = (text: string) => mend(text).fixes.map((fix) => fix.what);

describe("mending", () => {
  const cases: [string, string, string][] = [
    ["a trailing comma", '{"a": [1, 2, ], }', '{"a": [1, 2 ] }'],
    ["a missing comma", '{"a": 1 "b": [1 2 "x"]}', '{"a": 1, "b": [1, 2, "x"]}'],
    ["too many commas", "[,1,,2]", "[1,2]"],
    ["single quotes", "{'a': 'it\\'s', 'b': 'don't'}", '{"a": "it\'s", "b": "don\'t"}'],
    ["curly quotes", "{“a”: “b”}", '{"a": "b"}'],
    ["bare names", "{a: 1, $b_2: 2, data-id: 3, 4: 5}", '{"a": 1, "$b_2": 2, "data-id": 3, "4": 5}'],
    ["comments", '{\n  // the first\n  "a": 1, // one\n  /* two\n lines */\n  "b": 2 # end\n}', '{\n  "a": 1,\n  "b": 2\n}'],
    ["Python", '{"a": True, "b": None, "c": (1, 2), "d": u"x", "e": nan}', '{"a": true, "b": null, "c": [1, 2], "d": "x", "e": null}'],
    ["odd numbers", "[+5, .5, 5., 007, 0x1F, -0x10, 1_000_000, 1.50]", "[5, 0.5, 5, 7, 31, -16, 1000000, 1.50]"],
    ["bare words", "{city: New York, url: https://a.example/b?c=1, day: 2026-03-14, street: 12 Harbour Street}", '{"city": "New York", "url": "https://a.example/b?c=1", "day": "2026-03-14", "street": "12 Harbour Street"}'],
    ["quotes inside a text", '{"a": "she said "hi" to me", "b": "the "end", they say"}', '{"a": "she said \\"hi\\" to me", "b": "the \\"end\\", they say"}'],
    ["a line break inside a text", '["one\ntwo"]', '["one\\ntwo"]'],
    ["a forgotten quote", '{\n  "a": "one,\n  "b": 2\n}', '{\n  "a": "one",\n  "b": 2\n}'],
    ["a Windows path", '{"p": "C:\\Users\\data"}', '{"p": "C:\\\\Users\\\\data"}'],
    ["open brackets", '{"a": [1, {"b": 2', '{"a": [1, {"b": 2}]}'],
    ["open brackets in a formatted document", '{\n  "a": [\n    1,\n    2', '{\n  "a": [\n    1,\n    2\n  ]\n}'],
    ["a document cut off inside a text", '[{"a": "one"}, {"a": "tw', '[{"a": "one"}, {"a": "tw"}]'],
    ["a document cut off inside a name", '{"a": 1, "b', '{"a": 1}'],
    ["a document cut off after a colon", '{"a": 1, "b":', '{"a": 1, "b":null}'],
    ["a bracket of the wrong kind", '{"a": [1, 2}, "b": 3}', '{"a": [1, 2], "b": 3}'],
    ["a forgotten bracket in the middle", '{"a": {"b": [1, 2}, "c": 3}', '{"a": {"b": [1, 2]}, "c": 3}'],
    ["a list item closed the wrong way", '[{"a": 1], {"a": 2}]', '[{"a": 1}, {"a": 2}]'],
    ["a bracket too many", '{"a": 1}}', '{"a": 1}'],
    ["an equals sign", '{"a" = 1, "b" => 2}', '{"a" : 1, "b" : 2}'],
    ["code around it", 'const data = {"a": 1};', '{"a": 1}'],
    ["a callback", 'callback({"a": 1});', '{"a": 1}'],
    ["a fence", 'Here you go:\n```json\n{"a": 1}\n```\nAnything else?', '{"a": 1}\n'],
    ["database shells", '{"_id": ObjectId("5f1a"), "n": NumberLong(5), "at": ISODate("2026-01-01")}', '{"_id": "5f1a", "n": 5, "at": "2026-01-01"}'],
    ["values in a row", '{"a": 1}\n{"a": 2}', '[{"a": 1},\n{"a": 2}]'],
    ["members without brackets", '"a": 1,\n"b": 2', '{"a": 1,\n"b": 2}'],
    ["a gap", '{"a": , "b": 2}', '{"a": null, "b": 2}'],
    ["dots", '{"a": [1, 2, ...], ...}', '{"a": [1, 2 ] }'],
    ["invisible characters", '\uFEFF{"a":\u00A01}', '{"a": 1}'],
    ["triple quotes", '{"a": """one "two" three"""}', '{"a": "one \\"two\\" three"}'],
    ["a remark behind it", '{"a": 1} that is all', '{"a": 1}'],
    ["bare names in any language", '{"a": "x", größe: 5, имя: 1, b c: 2}', '{"a": "x", "größe": 5, "имя": 1, "b c": 2}'],
    ["a number with words behind it", '["x", 12 monkeys, 3]', '["x", "12 monkeys", 3]'],
    ["misspelt words", "[tru, flase, nul]", "[true, false, null]"],
    ["texts put together", '{"a": "one " + "two"}', '{"a": "one two"}'],
    ["a text that never ends", '{"a": "unfinished, "b": 2, "c": 3}', '{"a": "unfinished", "b": 2, "c": 3}'],
    ["a path with a backslash at its end", '{"a": "C:\\temp\\", "b": 1}', '{"a": "C:\\\\temp\\\\", "b": 1}'],
    ["a decimal comma", '{"a": 1,5, "b": 2}', '{"a": 1.5, "b": 2}'],
    ["a list that was never closed", '{"a": [1, 2, "c": 3}', '{"a": [1, 2], "c": 3}'],
    ["numbers that JSON does not have", '{"a": NaN, "b": -Infinity, "c": undefined}', '{"a": null, "b": null, "c": null}'],
  ];
  it.each(cases)("%s", (_name, broken, whole) => {
    expect(mended(broken)).toBe(whole);
  });

  it("keeps layout, order and digits, and says what it did where", () => {
    const text = '{\n    "id": 12345678901234567890,\n    "rate": 1.0,\n    name: \'Gull\',\n    "note": "ok",\n}';
    const result = mend(text);
    expect(result.text).toBe('{\n    "id": 12345678901234567890,\n    "rate": 1.0,\n    "name": "Gull",\n    "note": "ok"\n}');
    expect(result.fixes.map((fix) => [fix.what, fix.places.map((place) => place.line)])).toEqual([
      ["added quotes around property names", [4]],
      ["converted single quotes to double quotes", [4]],
      ["removed trailing commas", [5]],
    ]);
    const [place] = result.fixes[0].places;
    expect(result.text.slice(place.from, place.to)).toBe('"name"');
  });

  it("shows what it guessed: the old and the new side by side", () => {
    const guesses = (text: string) => mend(text).fixes.flatMap(({ what: name, guess, places }) => (guess ? places.map(({ line, was, now }) => [name, line, was, now]) : []));
    expect(guesses('{\n  "a": 01234,\n  "b": NaN\n}')).toEqual([
      ["removed zeros in front of numbers", 2, "01234", "1234"],
      ["replaced NaN, Infinity and undefined with null", 3, "NaN", "null"],
    ]);
    expect(guesses('{"path": "C:\\Users\\new"}')).toEqual([["doubled the backslashes in Windows paths", 1, '"C:\\Users\\new"', '"C:\\\\Users\\\\new"']]);
    // Nothing to ask about here.
    expect(guesses("{'a': 1, b: [2, 3,],}")).toEqual([]);
  });

  it("names every place, however many there are", () => {
    const { fixes } = mend(`[${"{a: 1},".repeat(700)}]`);
    expect(fixes.map(({ what: name, count }) => [name, count])).toEqual([
      ["added quotes around property names", 700],
      ["removed trailing commas", 1],
    ]);
  });

  it("mends JSON Lines line by line", () => {
    const { text, fixes } = mendLines("{a: 1}\n{\"b\": 2}\n{\"c\": [3, }\n");
    expect(text).toBe('{"a": 1}\n{"b": 2}\n{"c": [3] }\n');
    expect(fixes.flatMap(({ places }) => places.map(({ line }) => line)).sort()).toEqual([1, 3, 3]);
  });

  it("does nothing to good JSON", () => {
    const roll = dice(9);
    for (let k = 0; k < 400; k++) {
      const text = JSON.stringify(randomValue(roll), null, k % 2 ? 2 : 0);
      expect(mend(text).patches, text).toEqual([]);
    }
  });

  it("mends whatever is cut off", () => {
    const text = JSON.stringify({ boats: [{ name: 'Stubborn "Gull"', seats: 48, horn: true, at: [61.2, -4.9] }], note: null, open: "no\nyes" }, null, 2);
    for (let end = 2; end < text.length; end++) mended(text.slice(0, end));
  });

  it("either mends a damaged text or says where it is stuck", () => {
    const roll = dice(31);
    let good = 0;
    for (let k = 0; k < 1500; k++) {
      const text = JSON.stringify(randomValue(roll), null, k % 2 ? 2 : 0);
      const at = Math.floor(roll() * text.length);
      const broken = text.slice(0, at) + (k % 3 ? "" : [",", '"', "]", "}", ":", "x"][k % 6]) + text.slice(at + (k % 3 ? 1 : 0));
      try {
        mended(broken);
        good++;
      } catch (error) {
        expect(error instanceof MendError, `${broken}: ${String(error)}`).toBe(true);
        const { offset, line } = (error as MendError).error;
        expect(offset <= broken.length && line >= 1).toBe(true);
      }
    }
    expect(good).toBeGreaterThan(1200);
  });

  it("explains when it gives up", () => {
    expect(() => mend("")).toThrow("The document is empty");
    expect(() => mend('{"a" b "c" 1}')).toThrow('Expected ":"');
    expect(what("[1,]")).toEqual(["removed trailing commas"]);
  });
});

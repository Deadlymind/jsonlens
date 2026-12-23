import { SearchQuery } from "@codemirror/search";
import { describe, expect, it } from "vitest";
import { dice } from "../../lib/json/test-values";
import { allHits, hitAfter, hitBefore, hitsIn, replacementOf } from "./far-search";

const words = (search: string, more: Partial<ConstructorParameters<typeof SearchQuery>[0]> = {}) => new SearchQuery({ search, caseSensitive: true, ...more });
/** Small stretches, so that every kind of border is met. */
const replaced = (text: string, query: SearchQuery, stretch = 7, spare = 3) => {
  let out = "";
  let at = 0;
  for (const hit of hitsIn(text, query, 0, text.length, stretch, spare)) {
    if (!hit) continue;
    out += text.slice(at, hit.from) + replacementOf(query, hit);
    at = hit.to;
  }
  return out + text.slice(at);
};

describe("searching a text that is longer than the editor", () => {
  it("replaces what the language itself would replace, wherever the stretches begin", () => {
    const roll = dice(17);
    for (let k = 0; k < 400; k++) {
      const text = Array.from({ length: 60 }, () => ["a", "b", "ab", " ", "\n", "é", "😀", "aa"][Math.floor(roll() * 8)]).join("");
      const stretch = 1 + Math.floor(roll() * 20);
      expect(replaced(text, words("ab", { replace: "[x]" }), stretch)).toBe(text.replaceAll("ab", "[x]"));
      expect(replaced(text, words("aa", { replace: "" }), stretch)).toBe(text.replaceAll("aa", ""));
      expect(replaced(text, words("b\\n", { replace: "\\t" }), stretch)).toBe(text.replaceAll("b\n", "\t"));
      expect(replaced(text, words("(a+)(b)", { regexp: true, replace: "$2$1$$" }), stretch)).toBe(text.replace(/(a+)(b)/g, "$2$1$$"));
      expect(replaced(text, words("^a.*$", { regexp: true, replace: "<$&>" }), stretch)).toBe(text.replace(/^a.*$/gm, "<$&>"));
      expect(replaced(text, words("A", { caseSensitive: false, replace: "-" }), stretch)).toBe(text.replace(/a/gi, "-"));
    }
  });

  it("finds whole words only, also next to the border of a stretch", () => {
    const text = "art smart art. smartart art";
    for (let stretch = 1; stretch < 12; stretch++) expect(replaced(text, words("art", { wholeWord: true, replace: "X" }), stretch, 1)).toBe("X smart X. smartart X");
  });

  it("goes on at the other end of the text", async () => {
    const text = `${"x".repeat(700_000)}needle${"y".repeat(700_000)}needle${"z".repeat(10)}`;
    const query = words("needle");
    const [one, two] = [700_000, 1_400_006];
    const after = async (place: number) => (await hitAfter(text, query, place))?.from;
    const before = async (place: number) => (await hitBefore(text, query, place))?.from;
    expect([await after(0), await after(one + 6), await after(two + 6)]).toEqual([one, two, one]);
    expect([await before(text.length), await before(two), await before(one)]).toEqual([two, one, two]);
    expect([await hitAfter(text, words("nobody"), 5), await hitBefore(text, words("nobody"), 5)]).toEqual([null, null]);
    expect((await allHits(text, words("NEEDLE", { caseSensitive: false }))).map(({ from }) => from)).toEqual([one, two]);
  });
});

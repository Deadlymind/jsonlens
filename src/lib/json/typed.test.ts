import { describe, expect, it } from "vitest";
import { TEXT, NUMBER } from "./scan";
import { dice } from "./test-values";
import { typedOver, typedValue, woven } from "./typed";

describe("typing into a cell", () => {
  it("keeps numbers digit by digit and knows the three words", () => {
    expect(["1978", "-0.50", "1e400", "true", " null ", "12345678901234567890"].map(typedValue)).toEqual(["1978", "-0.50", "1e400", "true", "null", "12345678901234567890"]);
  });
  it("takes everything else as text", () => {
    expect(["", "19.", "007", "2026-05-02", "True", "null and void", "1 2", 'say "hi"'].map(typedValue)).toEqual(['""', '"19."', '"007"', '"2026-05-02"', '"True"', '"null and void"', '"1 2"', '"say \\"hi\\""']);
  });
});

describe("typing into a text with the line breaks of Windows", () => {
  // A field of the browser shows "\r\n" as "\n" and gives back "\n".
  const shown = (text: string) => text.replace(/\r\n?/g, "\n");
  it("changes only what was typed", () => {
    const text = "first\r\nsecond\r\nthird";
    expect(woven(text, shown(text))).toBe(text);
    expect(woven(text, "first\nsecond\nthird!")).toBe("first\r\nsecond\r\nthird!");
    expect(woven(text, "first\nnew\nsecond\nthird")).toBe("first\r\nnew\r\nsecond\r\nthird");
    expect(woven(text, "firstsecond\nthird")).toBe("firstsecond\r\nthird");
    expect(woven(text, "")).toBe("");
  });
  it("leaves mixed breaks and lonely \\r where they are", () => {
    expect(woven("a\r\nb\nc\rd", "a\nb\nc\nd.")).toBe("a\r\nb\nc\rd.");
    expect(woven("a\nb", "a\nb\nc")).toBe("a\nb\nc");
    const roll = dice(3);
    for (let k = 0; k < 2000; k++) {
      const text = Array.from({ length: 12 }, () => ["a", "b", "\r\n", "\n", "\r", "é"][Math.floor(roll() * 6)]).join("");
      const from = Math.floor(roll() * (shown(text).length + 1));
      const typed = `${shown(text).slice(0, from)}x${shown(text).slice(from)}`;
      const back = woven(text, typed);
      // One letter more, and every break is still the one it was.
      expect([shown(back), back.replace("x", "")]).toEqual([typed, text]);
    }
  });
});

describe("typing over a value", () => {
  it("keeps a postcode a text", () => {
    expect(typedOver("10245", { kind: TEXT, words: "10243" })).toBe('"10245"');
    expect(typedOver("true", { kind: TEXT, words: "false" })).toBe('"true"');
    expect(typedOver("5", { kind: TEXT, words: "unknown" })).toBe("5");
    expect(typedOver("6.50", { kind: NUMBER, words: null })).toBe("6.50");
    expect(typedOver("unknown", { kind: NUMBER, words: null })).toBe('"unknown"');
  });
  it("takes JSON as it is", () => {
    expect(typedOver('[1, {"a": 2}]', null)).toBe('[1, {"a": 2}]');
    expect(typedOver('"12"', { kind: NUMBER, words: null })).toBe('"12"');
    expect(typedOver("[draft] Puffins", null)).toBe('"[draft] Puffins"');
    expect(typedOver('"so" he said', null)).toBe('"\\"so\\" he said"');
  });
});

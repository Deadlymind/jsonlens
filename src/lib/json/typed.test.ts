import { describe, expect, it } from "vitest";
import { TEXT, NUMBER } from "./scan";
import { typedOver, typedValue } from "./typed";

describe("typing into a cell", () => {
  it("keeps numbers digit by digit and knows the three words", () => {
    expect(["1978", "-0.50", "1e400", "true", " null ", "12345678901234567890"].map(typedValue)).toEqual(["1978", "-0.50", "1e400", "true", "null", "12345678901234567890"]);
  });
  it("takes everything else as text", () => {
    expect(["", "19.", "007", "2026-05-02", "True", "null and void", "1 2", 'say "hi"'].map(typedValue)).toEqual(['""', '"19."', '"007"', '"2026-05-02"', '"True"', '"null and void"', '"1 2"', '"say \\"hi\\""']);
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

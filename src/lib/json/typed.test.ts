import { describe, expect, it } from "vitest";
import { typedValue } from "./typed";

describe("typing into a cell", () => {
  it("keeps numbers digit by digit and knows the three words", () => {
    expect(["1978", "-0.50", "1e400", "true", " null ", "12345678901234567890"].map(typedValue)).toEqual(["1978", "-0.50", "1e400", "true", "null", "12345678901234567890"]);
  });
  it("takes everything else as text", () => {
    expect(["", "19.", "007", "2026-05-02", "True", "null and void", "1 2", 'say "hi"'].map(typedValue)).toEqual(['""', '"19."', '"007"', '"2026-05-02"', '"True"', '"null and void"', '"1 2"', '"say \\"hi\\""']);
  });
});

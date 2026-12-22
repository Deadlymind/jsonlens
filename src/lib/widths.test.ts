import { describe, expect, it } from "vitest";
import { WIDEST, columnWidths } from "./widths";

describe("widths of the columns", () => {
  it("shows everything when there is room", () => {
    expect(columnWidths([120, 420, 200], 1000)).toEqual([120, 420, 200]);
  });
  it("cuts the longest columns when there is not", () => {
    expect(columnWidths([120, 420, 900], 500)).toEqual([120, WIDEST, WIDEST]);
  });
  it("gives what is left to the ones that need the least", () => {
    expect(columnWidths([900, 340, 100], 800)).toEqual([360, 340, 100]);
  });
  it("leaves room for the name and the filter of a narrow one", () => {
    expect(columnWidths([20], 1000)).toEqual([88]);
    expect(columnWidths([], 1000)).toEqual([]);
  });
});

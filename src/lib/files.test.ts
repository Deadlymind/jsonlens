import { describe, expect, it } from "vitest";
import { FileError, hintOf, notationOf, readText } from "./files";

const file = (bytes: BlobPart, name = "a.json") => new File([bytes], name);

describe("reading files", () => {
  it("reads UTF-8 and UTF-16, with or without a mark", async () => {
    expect(await readText(file('{"é":1}'))).toBe('{"é":1}');
    const wide = new Uint8Array([0xff, 0xfe, ...[...'{"é":1}'].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    expect(await readText(file(wide))).toBe('{"é":1}');
    expect(await readText(file(""))).toBe("");
  });
  it("refuses what is not text", async () => {
    await readText(file(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 1]))).then(
      () => expect("no error").toBe("an error"),
      (error: unknown) => expect(error instanceof FileError).toBe(true),
    );
  });
  it("knows a notation by its ending", () => {
    expect([notationOf("a.yml"), notationOf("A.CSV"), notationOf("b.tsv"), notationOf("c.json"), notationOf("Makefile")]).toEqual(["yaml", "csv", "csv", "json", "json"]);
    expect([hintOf("log.ndjson"), hintOf("log.jsonl"), hintOf("a.json")]).toEqual(["lines", "lines", "auto"]);
  });
});

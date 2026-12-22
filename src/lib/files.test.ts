import { describe, expect, it } from "vitest";
import { FileError, guessNotation, hintOf, isTelling, notationOf, readText, stem } from "./files";
import { brokenFerry, csvSample, ferry, samples, yamlSample } from "./samples";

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
    expect([isTelling("a.JSON"), isTelling("b.yml"), isTelling("c.tsv"), isTelling("d.txt"), isTelling("Makefile"), isTelling("")]).toEqual([true, true, true, false, false, false]);
    expect([stem("sales.2026.csv"), stem("Makefile"), stem(".json")]).toEqual(["sales.2026", "Makefile", ""]);
  });
});

describe("texts that do not say what they are", () => {
  const all = (texts: string[]) => texts.map((text) => guessNotation(text));

  it("knows YAML", () => {
    expect(guessNotation(yamlSample)).toBe("yaml");
    expect(
      all([
        "name: Ada\nage: 36",
        "- gull\n- tern",
        "# who sails\ncrew:\n  - name: Ada\n    boats: [Gull, Tern]\n  - name: Bo",
        "---\nanything",
        "first name: Ada\nat: 2026-01-02T10:00:00Z",
        "note: |\n  Knock twice,\n  then wait.\nopen: true",
        "url: https://example.com/a?b=c",
        "\uFEFFname: Ada",
      ]),
    ).toEqual(Array(8).fill("yaml"));
  });

  it("knows a table", () => {
    expect(guessNotation(csvSample)).toBe("csv");
    expect(all(["id,name\n1,Ada", "id;name\r\n1;Ada\r\n", "id\tname\n1\tAda, of Hal", '"id","name"\n1,"Hal, the island"', "1,2,3\n4,5,6", "name,note\nAda,says: hello"])).toEqual(Array(6).fill("csv"));
  });

  it("leaves everything else to the reader of JSON, which can mend it", () => {
    for (const { text } of samples) expect(guessNotation(text())).toBe("json");
    expect(guessNotation(brokenFerry())).toBe("json");
    expect(guessNotation(ferry().slice(40))).toBe("json");
    expect(
      all([
        "",
        "  \n",
        "42",
        '"a text"',
        "Hello world, this is a text.",
        "Hello, world\nHow are you, friend",
        '"id": 1,\n"name": "Ada"',
        "name: 'Ada',\nage: 36,",
        "const boats = {\n  name: 'Gull'\n};",
        "let a = 1;\nlet b = 2;",
        "<html>\n<p>a: b</p>",
        "// a comment\n[1, 2]",
        "| a | b |\n|---|---|",
        "2026-01-01 10:00:00 INFO: started\n2026-01-01 10:00:01 INFO: ready",
        "A=1\nB=2",
        '{"a":1}\n{"a":2}',
        // Only the braces are missing here.
        '"first name": Ada\n"age": 36',
      ]),
    ).toEqual(Array(17).fill("json"));
  });

  it("looks at the beginning of a long text only", () => {
    expect(guessNotation("id,name\n" + "12,Ada\n".repeat(400_000))).toBe("csv");
    expect(guessNotation("- gull\n".repeat(400_000))).toBe("yaml");
    expect(guessNotation("a".repeat(3_000_000))).toBe("json");
  });
});

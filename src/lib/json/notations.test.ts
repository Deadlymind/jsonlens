import { describe, expect, it } from "vitest";
import { scan } from "./scan";
import { toTypes } from "./types-write";
import { isPlain, toYaml } from "./yaml-write";

describe("YAML", () => {
  it("writes blocks, keeps digits, and quotes only what another reader would misunderstand", () => {
    const doc = scan(
      JSON.stringify({ line: "Puffin Line", season: "2026", open: true, "no": "no", none: null, empty: {}, list: [], rate: 0, boats: [{ name: "Gull", crew: ["Ola", { cook: "Siv" }] }, [1, [2]], "a: b"], note: "one\ntwo\n", at: "07:40" }).replace('"rate":0', '"rate":1.50'),
    );
    expect(toYaml(doc)).toBe(`line: Puffin Line
season: "2026"
open: true
"no": "no"
none: null
empty: {}
list: []
rate: 1.50
boats:
  - name: Gull
    crew:
      - Ola
      - cook: Siv
  - - 1
    - - 2
  - "a: b"
note: |
  one
  two
at: "07:40"
`);
    expect(toYaml(scan('{"a":{"b":[1]}}'), 4)).toBe("a:\n    b:\n        - 1\n");
    expect(toYaml(scan('"x"'))).toBe("x\n");
  });
  it("knows which texts are safe without quotes", () => {
    for (const text of ["Puffin Line", "https://a.example/b?c=d", "a#b", "C3PO", "it's", "naïve", "😀 ok", "v1.2-beta"]) expect(isPlain(text), text).toBe(true);
    for (const text of ["", "yes", "NULL", "~", "12", "1_000", "1e5", "0x1F", "2026-03-14", "12:30:00", ".inf", "- a", "a: b", "a #b", "a:", " a", "a ", "[x", "*x", "@x", "a\tb", "%x", "=", "<<", "\u2028"]) expect(isPlain(text), JSON.stringify(text)).toBe(false);
  });
});

describe("TypeScript", () => {
  it("merges the items of a list and marks what some lack", () => {
    const doc = scan('{"boats":[{"name":"Gull","seats":48,"horn":true},{"name":"Auk","seats":null,"crew":[{"id":1}]}],"tags":[],"odd key":{},"mixed":[1,"a",null]}');
    expect(toTypes(doc, "fleet")).toBe(`export interface Fleet {
  boats: Boat[];
  tags: unknown[];
  "odd key": Record<string, unknown>;
  mixed: (string | number | null)[];
}

export interface Boat {
  name: string;
  seats: number | null;
  horn?: boolean;
  crew?: Crew[];
}

export interface Crew {
  id: number;
}
`);
  });
  it("names a list and a single value", () => {
    expect(toTypes(scan('[{"a":1}]'))).toBe("export type Root = RootItem[];\n\nexport interface RootItem {\n  a: number;\n}\n");
    expect(toTypes(scan("3"))).toBe("export type Root = number;\n");
    expect(toTypes(scan("{}"))).toBe("export type Root = Record<string, unknown>;\n");
  });
  it("does not take a name that TypeScript uses itself", () => {
    expect(toTypes(scan('{"record":{"a":{}},"date":{"y":1}}'))).toContain("record: RecordType;");
    expect(toTypes(scan('{"été":{"x":1}}'))).toContain("été: Été;");
  });
});

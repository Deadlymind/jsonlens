import { describe, expect, it } from "vitest";
import { insideBlock, paintCsv, paintTypes, paintYaml } from "./paint-others";
import { readDocument, scan } from "./scan";
import { toTypes } from "./types-write";
import { toYaml } from "./yaml-write";
import { ferry, yamlSample } from "../samples";
import type { Token } from "./write";

const tones = (tokens: readonly Token[]) => tokens.filter(({ tone }) => tone !== "mark").map(({ text, tone }) => `${text}=${tone}`);
const whole = (tokens: readonly Token[]) => tokens.map(({ text }) => text).join("");

describe("colours of the other notations", () => {
  it("paints TypeScript", () => {
    expect(tones(paintTypes('  number?: string | "a b";'))).toEqual(["number=name", "string=text", '"a b"=text']);
    expect(tones(paintTypes("export interface Boat {"))).toEqual(["export=note", "interface=note", "Boat=name"]);
  });
  it("paints CSV", () => {
    expect(tones(paintCsv('12,true,"a ""b"", c",Pier 12,-1.5'))).toEqual(["12=number", "true=bool", '"a ""b"", c"=text', "Pier 12=text", "-1.5=number"]);
  });
  it("paints YAML by what a value means, not by how it looks", () => {
    expect(tones(paintYaml('  - name: Stubborn Gull  # the "old" one'))).toEqual(["name=name", "Stubborn Gull=text", '# the "old" one=note']);
    expect(tones(paintYaml("seats: 48"))).toEqual(["seats=name", "48=number"]);
    expect(tones(paintYaml('"12": "48"'))).toEqual(['"12"=name', '"48"=text']);
    expect(tones(paintYaml("- ~"))).toEqual(["~=null"]);
    expect(tones(paintYaml("open: true"))).toEqual(["open=name", "true=bool"]);
    expect(tones(paintYaml("at: 10:30 sharp"))).toEqual(["at=name", "10:30 sharp=text"]);
    expect(tones(paintYaml("home: *port"))).toEqual(["home=name", "*port=note"]);
    expect(tones(paintYaml("sizes: [1, two words, false]"))).toEqual(["sizes=name", "1=number", "two words=text", "false=bool"]);
    expect(tones(paintYaml("  true: story", true))).toEqual(["true: story=text"]);
    expect(tones(paintYaml("note: >-"))).toEqual(["note=name"]);
  });
  it("finds text blocks", () => {
    const lines = ["", "a: |", "  one: 1", "", "    two", "  three", "b:", "  c: 1"];
    expect([2, 3, 5, 6, 7, 8].map((n) => insideBlock((k) => lines[k - 1], n))).toEqual([false, true, true, true, false, false]);
  });
  it("never loses a character", () => {
    const doc = scan(ferry());
    for (const line of [...toYaml(doc).split("\n"), ...yamlSample.split("\n"), "- - a", "?", "'it''s': \"x", "{a: b, c: [1,2]}", "--- # start"]) expect(whole(paintYaml(line))).toBe(line);
    for (const line of toTypes(doc).split("\n")) expect(whole(paintTypes(line))).toBe(line);
    for (const line of ["a;;\"open", "", "1,,2"]) expect(whole(paintCsv(line))).toBe(line);
  });
  it("agrees with the values themselves", () => {
    const doc = readDocument('{"a":["1","true","null","~","x: y","# no"," pad","-","1e5",1e5,true,null,"0x1f"]}');
    const lines = toYaml(doc).trimEnd().split("\n").slice(1);
    expect(lines.map((line) => tones(paintYaml(line)).at(-1)?.split("=").at(-1))).toEqual(["text", "text", "text", "text", "text", "text", "text", "text", "text", "number", "bool", "null", "text"]);
  });
});

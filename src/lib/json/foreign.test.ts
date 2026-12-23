import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { writeCsv } from "./csv";
import { ForeignError, csvToJson, yamlToJson } from "./foreign";
import { Notes } from "./notes";
import { scan, valueOf } from "./scan";
import { dice, randomValue } from "./test-values";
import { readTable } from "./table";
import { toYaml } from "./yaml-write";

const reading = { delimiter: "auto", header: true, nested: true, detect: true } as const;

describe("CSV to JSON", () => {
  it("reads types and rebuilds what was nested", () => {
    const text = "id,name,at.lat,tags.0,tags.1,ok\n1,Gull,61.20,old,red,TRUE\n2,\"Auk, the\",,,,\n";
    expect(csvToJson(text, reading)).toBe('[{"id":1,"name":"Gull","at":{"lat":61.20},"tags":["old","red"],"ok":true},{"id":2,"name":"Auk, the","at":{"lat":null},"tags":[],"ok":null}]');
    expect(csvToJson("a.b\n1", { ...reading, nested: false })).toBe('[{"a.b":1}]');
    expect(csvToJson("a\n1", { ...reading, detect: false })).toBe('[{"a":"1"}]');
    expect(csvToJson("a;b\n1;2", { ...reading, header: false })).toBe('[["a","b"],[1,2]]');
  });
  it("keeps long numbers, extra cells and names that are used twice", () => {
    expect(csvToJson("id,a,a,\n12345678901234567890,1,2,3,4", reading)).toBe('[{"id":"12345678901234567890","a":1,"a_2":2,"column4":3,"column5":4}]');
    expect(csvToJson("__proto__.x,constructor\n1,2", reading)).toBe('[{"__proto__":{"x":1},"constructor":2}]');
  });
  it("says what is wrong", () => {
    expect(() => csvToJson("", reading)).toThrow("empty");
    expect(() => csvToJson('a\n"b', reading)).toThrow(ForeignError);
  });
  it("comes back from what the table writes", () => {
    const text = '[{"a":1.50,"b":{"c":"x, y","d":[1,2]}},{"a":2,"b":{"c":"say \\"hi\\"","d":[3]}}]';
    const doc = scan(text);
    const csv = writeCsv(doc, readTable(doc, 0, { nested: true, lists: true }), { delimiter: ",", header: true });
    expect(csv).toBe('a,b.c,b.d.0,b.d.1\n1.50,"x, y",1,2\n2,"say ""hi""",3,');
    expect(csvToJson(csv, reading)).toBe(text);
  });
});

describe("YAML to JSON", () => {
  it("applies anchors, keeps long whole numbers and joins several documents", () => {
    expect(yamlToJson("base: &b { x: 1 }\nuse:\n  <<: *b\n  y: 12345678901234567890\n")).toBe('{"base":{"x":1},"use":{"x":1,"y":12345678901234567890}}');
    expect(yamlToJson("a: 1\n---\nb: .nan\n")).toBe('[{"a":1},{"b":null}]');
  });
  // Every value here was worked out by hand from the YAML 1.2 rules, not with the library that reads the text.
  it("keeps numbers as they are written, and names in the order of the file", () => {
    const text = "b: 1.10\n10: 1.0\n2: 3.14159265358979323846\na: 1e400\n01: -0\nhex: 0x1F\noct: 0o17\nsum: +5\nhalf: .5\nfull: 5.\nid: 0042\n";
    expect(yamlToJson(text)).toBe('{"b":1.10,"10":1.0,"2":3.14159265358979323846,"a":1e400,"01":-0,"hex":31,"oct":15,"sum":5,"half":0.5,"full":5,"id":42}');
  });
  it("says what JSON has no word for", () => {
    const notes = new Notes();
    expect(yamlToJson("a: .inf\nb: -.Inf\nc: .NaN\nd: 2026-03-14\ne: ~\nf:\n", notes)).toBe('{"a":null,"b":null,"c":null,"d":"2026-03-14","e":null,"f":null}');
    expect(notes.list.map(({ kind, count, was }) => [kind, count, was])).toEqual([["noNumbers", 3, ".inf"]]);
  });
  it("reads names that are no texts, sets, ordered lists and bytes", () => {
    expect(yamlToJson("2.50: a\ntrue: b\nnull: c\n? [1, 2]\n: d\n")).toBe('{"2.50":"a","true":"b","null":"c","[1,2]":"d"}');
    expect(yamlToJson("!!set {x, y}")).toBe('{"x":null,"y":null}');
    // An ordered map is a list of pairs in the file, and stays one.
    const notes = new Notes();
    expect(yamlToJson("!!omap [b: 1, a: 2]", notes)).toBe('[{"b":1},{"a":2}]');
    expect(notes.list.map(({ kind, was }) => [kind, was])).toEqual([["tags", "!!omap"]]);
    expect(yamlToJson("k: !!binary aGk=")).toBe('{"k":"aGk="}');
    expect(yamlToJson("k: !!str 12\nl: !!float 1\nm: !!int 7")).toBe('{"k":"12","l":1,"m":7}');
  });
  it("merges like the text says, with its own names first in line", () => {
    expect(yamlToJson("a: &a {x: 1, y: 1.0}\nb: &b {y: 2, z: 3}\nc:\n  <<: [*a, *b]\n  z: 4\n")).toBe('{"a":{"x":1,"y":1.0},"b":{"y":2,"z":3},"c":{"x":1,"y":1.0,"z":4}}');
  });
  it("refuses what would run in a circle, or grow without an end", () => {
    expect(() => yamlToJson("a: &a [*a]")).toThrow("inside its own value");
    const bomb = ["a: &a [x,x,x,x,x,x,x,x,x,x]", ..."bcdefghi".split("").map((name, k) => `${name}: &${name} [${Array(10).fill(`*${"abcdefgh"[k]}`).join(",")}]`)].join("\n");
    expect(() => yamlToJson(bomb)).toThrow("too large");
    expect(() => yamlToJson("a: 1\na: 2")).toThrow("unique");
    expect(() => yamlToJson("a: *nobody")).toThrow("nobody");
  });
  it("says where a mistake is", () => {
    try {
      yamlToJson("a: 1\n b: 2\n");
      expect(false).toBe(true);
    } catch (error) {
      expect(error instanceof ForeignError && error.line).toBeGreaterThan(0);
      expect((error as ForeignError).code).toBeTruthy();
    }
    expect(() => yamlToJson("")).toThrow("empty");
  });
});

describe("JSON to YAML", () => {
  it("is read back as the same value, by the YAML 1.2 and the YAML 1.1 rules", () => {
    const roll = dice(13);
    for (let k = 0; k < 1500; k++) {
      const value = randomValue(roll, 5);
      const yaml = toYaml(scan(JSON.stringify(value)), k % 2 ? 2 : 4);
      expect(parse(yaml), yaml).toEqual(JSON.parse(JSON.stringify(value)));
      expect(parse(yaml, { version: "1.1" }), yaml).toEqual(JSON.parse(JSON.stringify(value)));
    }
  });
  it("comes back digit by digit", () => {
    const text = '{"id":12345678901234567890,"text":"one\\ntwo\\n","odd":"- x: y #z","long":"yes"}';
    expect(yamlToJson(toYaml(scan(text)))).toBe(text);
    expect(valueOf(scan(yamlToJson(toYaml(scan("[]")))), 0)).toEqual([]);
  });
  it("writes letters that nobody sees as escapes, and numbers as they were", () => {
    expect(toYaml(scan('{"a":"x\\u0085y","b":"\\u2028","c":"\\u2029","d":"\\ufeffz","e":"\\u007f","f":1e5,"g":1.10,"h":-0}'))).toBe('a: "x\\u0085y"\nb: "\\u2028"\nc: "\\u2029"\nd: "\\ufeffz"\ne: "\\u007f"\nf: 1e5\ng: 1.10\nh: -0\n');
  });
});

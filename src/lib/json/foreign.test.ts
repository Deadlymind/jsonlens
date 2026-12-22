import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ForeignError, csvToJson, jsonText, yamlToJson } from "./foreign";
import { scan, valueOf } from "./scan";
import { dice, randomValue } from "./test-values";
import { readTable, writeCsv } from "./table";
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
    expect(jsonText({ a: undefined, b: Infinity })).toBe('{"a":null,"b":null}');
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
});

import { describe, expect, it } from "vitest";
import { toJsonPath } from "./paths";
import { pathOf, scan } from "./scan";
import { dice, randomValue } from "./test-values";
import { checkDocument, inferSchema, isWhole, ruleNode } from "./schema";

const check = (value: unknown, schema: unknown) => {
  const doc = scan(typeof value === "string" && value.startsWith("raw:") ? value.slice(4) : JSON.stringify(value));
  return { ...checkDocument(doc, scan(JSON.stringify(schema))), doc };
};
const rules = (value: unknown, schema: unknown) => {
  const { faults, doc } = check(value, schema);
  return faults.map((fault) => `${toJsonPath(pathOf(doc, fault.node))} ${fault.rule}`);
};

describe("describing data", () => {
  it("merges the items of a list", () => {
    const doc = scan(
      JSON.stringify([
        { id: 1, name: "Gull", at: "2026-03-14T09:30:00Z", state: "afloat", length: 19.4, crew: ["Ola"] },
        { id: 2, name: null, at: "2026-03-15T09:30:00+02:00", state: "ashore", length: 12, crew: [] },
      ]),
    );
    expect(inferSchema(doc)).toEqual({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "integer" },
          name: { type: ["string", "null"] },
          at: { type: "string", format: "date-time" },
          state: { type: "string" },
          length: { type: "number" },
          crew: { type: "array", items: { type: "string" } },
        },
        required: ["id", "name", "at", "state", "length", "crew"],
      },
    });
  });

  it("offers choices when a text only takes a few values", () => {
    const doc = scan(JSON.stringify(Array.from({ length: 12 }, (_, k) => ["red", "blue", "green"][k % 3])));
    expect(inferSchema(doc)).toMatchObject({ items: { type: "string", enum: ["blue", "green", "red"] } });
    expect(inferSchema(doc, 0, { formats: true, choices: false, closed: true }).items).toEqual({ type: "string" });
  });

  it("always fits the data it was made from", () => {
    const roll = dice(41);
    for (let k = 0; k < 600; k++) {
      const value = randomValue(roll, 4);
      const doc = scan(JSON.stringify(value));
      const schema = inferSchema(doc, 0, { formats: true, choices: true, closed: true });
      expect(rules(value, schema), `${JSON.stringify(value)} against ${JSON.stringify(schema)}`).toEqual([]);
    }
  });

  it("knows whole numbers however they are written", () => {
    expect(["5", "5.0", "5e2", "0", "-0.0"].every(isWhole)).toBe(true);
    expect(["5.1", "5e-1"].some(isWhole)).toBe(false);
  });
});

describe("checking data", () => {
  const boat = {
    type: "object",
    properties: {
      name: { type: "string", minLength: 2, maxLength: 5, pattern: "^[A-Z]" },
      seats: { type: "integer", minimum: 1, exclusiveMaximum: 100 },
      state: { enum: ["afloat", "ashore"] },
      day: { format: "date" },
      crew: { type: "array", items: { $ref: "#/$defs/person" }, minItems: 1, uniqueItems: true },
    },
    required: ["name", "seats"],
    additionalProperties: false,
    $defs: { person: { type: "object", required: ["name"], properties: { boss: { $ref: "#/$defs/person" } } } },
  };

  it("names every value that does not fit, and why", () => {
    expect(rules({ name: "Gull", seats: 4, state: "afloat", day: "2026-02-28", crew: [{ name: "Ola", boss: { name: "Siv" } }] }, boat)).toEqual([]);
    expect(rules({ name: "gullible", seats: 4.5, state: "sunk", day: "2026-02-30", colour: 1 }, boat)).toEqual(["$.name maxLength", "$.name pattern", "$.seats type", "$.state enum", "$.day format", "$.colour additionalProperties"]);
    expect(rules({ seats: 100, crew: [{ name: "Ola", boss: {} }, { name: "Per" }, { name: "Per" }] }, boat)).toEqual(["$ required", "$.seats exclusiveMaximum", "$.crew[0].boss required", "$.crew[2] uniqueItems"]);
  });

  it("says what was expected and what is there", () => {
    const { faults } = check({ seats: "4" }, { properties: { seats: { type: ["integer", "null"] } } });
    expect(faults).toMatchObject([{ rule: "type", expected: ["integer", "null"], actual: "string", at: "#/properties/seats/type" }]);
  });

  it("compares numbers exactly", () => {
    expect(rules("raw:0.3", { multipleOf: 0.1 })).toEqual([]);
    expect(rules("raw:12345678901234567891", { multipleOf: 2 })).toEqual(["$ multipleOf"]);
    expect(rules("raw:5.0", { type: "integer" })).toEqual([]);
    expect(rules("raw:5", { minimum: 5, exclusiveMinimum: true })).toEqual(["$ exclusiveMinimum"]);
  });

  it("knows combinations and shows the closest form", () => {
    const forms = { oneOf: [{ type: "string" }, { type: "object", required: ["a", "b"] }, { type: "object", required: ["a"] }] };
    expect(rules("x", forms)).toEqual([]);
    expect(rules({ a: 1 }, forms)).toEqual([]);
    expect(rules({ a: 1, b: 2 }, forms)).toEqual(["$ oneOfSeveral"]);
    const { faults } = check({}, forms);
    expect(faults[0]).toMatchObject({ rule: "oneOf", count: 3, because: [{ rule: "required", name: "a" }] });
    expect(rules(3, { not: { type: "integer" } })).toEqual(["$ not"]);
    expect(rules({ kind: "a" }, { if: { properties: { kind: { const: "a" } } }, then: { required: ["x"] }, else: { required: ["y"] } })).toEqual(["$ required"]);
    expect(rules([1, "a"], { contains: { type: "null" } })).toEqual(["$ contains"]);
    expect(rules({ card: 1 }, { dependentRequired: { card: ["address"] } })).toEqual(["$ dependentRequired"]);
    expect(rules({ "a b": 1 }, { propertyNames: { pattern: "^\\w+$" } })).toEqual(["$['a b'] propertyNames"]);
    expect(rules([1, "x", true], { prefixItems: [{ type: "integer" }, { type: "integer" }], items: false })).toEqual(["$[1] type", "$[2] false"]);
  });

  it("does not run in circles and is honest about what it cannot do", () => {
    expect(rules({ a: { a: {} } }, { $ref: "#" })).toEqual([]);
    expect(rules({ a: { a: 3 } }, { type: "object", additionalProperties: { $ref: "#" } })).toEqual(["$.a.a type"]);
    const odd = check({ a: "x" }, { $ref: "https://a.example/b.json", unevaluatedProperties: false, type: "objekt", properties: { a: { format: "colour" } }, patternProperties: { "(": true } });
    expect(odd.skipped).toEqual(["format: colour", "unevaluatedProperties"]);
    expect(odd.problems.map((problem) => problem.what)).toEqual(["reference", "type", "pattern"]);
    expect(check({ a: 1 }, { $ref: "#person", $defs: { p: { $anchor: "person", required: ["b"] } } }).faults).toMatchObject([{ rule: "required", name: "b" }]);
  });

  it("finds a rule in the text of the schema", () => {
    const schema = scan(JSON.stringify(boat));
    expect(toJsonPath(pathOf(schema, ruleNode(schema, "#/properties/crew/items/$ref/required")))).toBe("$.properties.crew.items.$ref");
  });
});

import { describe, expect, it } from "vitest";
import { ferry, orderBefore, radioLog } from "../samples";
import { query } from "./query";
import { readDocument, scan } from "./scan";
import { suggestPaths } from "./suggest";

describe("questions for a document", () => {
  it("only asks what the document can answer", () => {
    for (const text of [ferry(), orderBefore(), radioLog(), '{"odd name":[{"a b":"x","n":1},{"a b":"yy","n":2}]}']) {
      const doc = readDocument(text);
      const questions = suggestPaths(doc);
      expect(questions.length).toBeGreaterThan(5);
      for (const { typed } of questions) expect(query(doc, typed).nodes.length, typed).toBeGreaterThan(0);
      expect(new Set(questions.map(({ typed }) => typed)).size).toBe(questions.length);
    }
  });
  it("splits a list with a number", () => {
    const doc = scan('[{"depth":3},{"depth":12.50},{"depth":40}]');
    const [question] = suggestPaths(doc).filter(({ asks }) => asks === "number");
    expect(question).toEqual({ typed: "$[?@.depth > 12.50]", asks: "number", name: "depth" });
  });
  it("has little to ask where there is little", () => {
    expect(suggestPaths(scan(""))).toEqual([]);
    expect(suggestPaths(scan("3")).map(({ typed }) => typed)).toEqual(["$"]);
    expect(suggestPaths(scan('{"a":{"b":1}}')).map(({ typed }) => typed)).toEqual(["$", "$.*", "$..a"]);
  });
});

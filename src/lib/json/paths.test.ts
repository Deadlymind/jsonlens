import { describe, expect, it } from "vitest";
import { fromPointer, toDotPath, toJsonPath, toPointer, type PathSegment } from "./paths";
import { query } from "./query";
import { pathOf, scan } from "./scan";

const odd: PathSegment[] = ["a.b", "~/slash", "it's", "", "line\nbreak", 0];

describe("paths in three notations", () => {
  it("writes them the way people do", () => {
    expect(toDotPath(["boats", 0, "name"])).toBe("boats[0].name");
    expect(toDotPath([0, "a b"])).toBe('[0]["a b"]');
    expect(toJsonPath(["boats", 0, "a b"])).toBe("$.boats[0]['a b']");
    expect(toPointer(["boats", 0, "a/b"])).toBe("/boats/0/a~1b");
    expect([toDotPath([]), toJsonPath([]), toPointer([])]).toEqual(["", "$", ""]);
  });

  it("reads a pointer back, whatever the names are", () => {
    expect(fromPointer(toPointer(odd))).toEqual(odd.map(String));
    expect(fromPointer("")).toEqual([]);
    expect(fromPointer("/~01")).toEqual(["~1"]);
    expect(fromPointer("boats")).toBeNull();
  });

  it("writes a JSONPath that finds exactly this value again", () => {
    const doc = scan(JSON.stringify({ "a.b": { "~/slash": { "it's": { "": { "line\nbreak": [7, 8] } } } } }));
    const found = query(doc, toJsonPath(odd));
    expect(found.nodes).toHaveLength(1);
    expect(pathOf(doc, found.nodes[0])).toEqual(odd);
  });
});

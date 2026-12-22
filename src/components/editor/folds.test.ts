import { foldable } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { bracketFolds, indentFolds } from "./folds";

/** What each line of a text can be folded into: the number of the last line that disappears, or null. */
function foldsOf(doc: string, extensions: Extension): (number | null)[] {
  const state = EditorState.create({ doc, extensions });
  return Array.from({ length: state.doc.lines }, (_, k) => {
    const line = state.doc.line(k + 1);
    const range = foldable(state, line.from, line.to);
    return range ? state.doc.lineAt(range.to).number : null;
  });
}

describe("folding without a parser", () => {
  it("folds objects and lists up to their closing bracket", () => {
    expect(foldsOf('{\n  "boats": [\n    1,\n    2\n  ],\n  "open": true\n}\n', bracketFolds)).toEqual([7, 5, null, null, null, null, null, null]);
  });
  it("has nothing to fold in the last line, whatever is written there", () => {
    expect(foldsOf("{", bracketFolds)).toEqual([null]);
    expect(foldsOf('{\n  "a": [', bracketFolds)).toEqual([null, null]);
    expect(foldsOf("", bracketFolds)).toEqual([null]);
    expect(foldsOf("boats:", indentFolds)).toEqual([null]);
  });
  it("folds YAML by how far lines are in", () => {
    expect(foldsOf("boats:\n  - name: Maybe\n    seats: 18\nopen: true", indentFolds)).toEqual([3, 3, null, null]);
  });
});

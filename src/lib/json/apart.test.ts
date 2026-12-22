import { describe, expect, it } from "vitest";
import { apart, cutTokens, intoSight } from "./apart";
import { paint } from "./paint";
import { dice } from "./test-values";

/** What is marked on each side of two texts, written as JSON the way the comparison shows them. */
const marked = (a: string, b: string) => {
  const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
  const part = apart(left, right, 1);
  return part && [left.slice(part.from, part.left), right.slice(part.from, part.right)];
};

describe("what differs inside of two texts", () => {
  it("marks whole words", () => {
    expect(marked("Knock on the blue door.", "Knock on the red door.")).toEqual(["blue", "red"]);
    expect(marked("Two boats left", "Two boots left")).toEqual(["boats", "boots"]);
    expect(marked("Kai 3, Mir", "Kai 14, Mir")).toEqual(["3", "14"]);
    expect(marked("Ærlig talt, nei", "Ærlig sagt, nei")).toEqual(["talt", "sagt"]);
  });
  it("marks something that was put in or left out on one side only", () => {
    expect(marked("Takes bicycles", "Takes bicycles and dogs")).toEqual(["", " and dogs"]);
    expect(marked("knock loudly twice", "knock twice")).toEqual(["loudly ", ""]);
  });
  it("marks nothing when the texts share no word", () => {
    expect(marked("Gull", "Tern")).toBeNull();
    expect(marked("boat", "boats")).toBeNull();
    expect(marked("same", "same")).toBeNull();
    expect(marked("", "new")).toBeNull();
  });
  it("never cuts an escape or a letter of two halves in two", () => {
    expect(marked("a line\nblue", "a line\nred")).toEqual(["\\nblue", "\\nred"]);
    expect(marked("sun \u{1F31E} up", "sun \u{1F31D} up")).toEqual(["\u{1F31E}", "\u{1F31D}"]);
    const roll = dice(5);
    const signs = ["a", "b", " ", "\n", "\\", '"', "\u{1F31E}", "\u{1F31D}", "é", "."];
    const text = () => Array.from({ length: Math.floor(roll() * 9) }, () => signs[Math.floor(roll() * signs.length)]).join("");
    for (let k = 0; k < 4000; k++) {
      const [head, tail] = [text(), text()];
      const [left, right] = [JSON.stringify(head + text() + tail), JSON.stringify(head + text() + tail)];
      const part = apart(left, right, 1);
      if (!part) continue;
      // What is outside of the marks is the same, and every piece can still be read on its own.
      expect(left.slice(0, part.from) + left.slice(part.left)).toBe(right.slice(0, part.from) + right.slice(part.right));
      for (const [line, to] of [[left, part.left], [right, part.right]] as const)
        for (const piece of [line.slice(1, part.from), line.slice(part.from, to), line.slice(to, -1)]) {
          expect(JSON.stringify(JSON.parse(`"${piece}"`)), `${left} ${right}`).toBe(`"${piece}"`);
          expect(piece.isWellFormed(), piece).toBe(true);
        }
    }
  });
});

describe("a line that is too long", () => {
  it("shows what differs, with a few words before it", () => {
    const say = (words: string) => `"note": ${JSON.stringify(words)}`;
    const [left, right] = ["blue", "red"].map((colour) => say(`Walk along the quay until the sheds end, then knock on the ${colour} door and wait.`));
    const part = apart(left, right, 9)!;
    const shown = intoSight(left, part, "left", 40);
    expect(shown.line.startsWith('"note": "…')).toBe(true);
    expect(shown.line.slice(shown.from, shown.to)).toBe("blue");
    expect(shown.to).toBeLessThan(40);
    const other = intoSight(right, part, "right", 40);
    expect(other.line.slice(other.from, other.to)).toBe("red");
    expect(other.from).toBe(shown.from);
    // There is room for all of it: nothing gives way.
    expect(intoSight(left, part, "left", 200)).toEqual({ line: left, from: part.from, to: part.left });
  });
  it("cuts the coloured pieces at the marks", () => {
    const line = '"note": "the blue door"';
    const cut = cutTokens(paint(line), 13, 17);
    expect(cut.map((tokens) => tokens.map(({ text }) => text).join(""))).toEqual(['"note": "the ', "blue", ' door"']);
    expect(cut[1][0].tone).toBe("text");
    expect(cutTokens(paint(line), 13, 13)[1]).toEqual([]);
  });
});

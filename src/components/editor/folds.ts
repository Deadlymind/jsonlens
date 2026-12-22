import { codeFolding, foldGutter, foldService } from "@codemirror/language";
import type { Extension, Line, Text } from "@codemirror/state";

interface Range {
  from: number;
  to: number;
}

/** Branches with more lines than this are not looked through while somebody types. */
const MOST_LINES = 20_000;

type Search = (line: Line, next: Iterable<string>) => Range | null;

/** From behind the opening bracket at the end of a line up to the closing one, which starts the next line that is not further in. */
const byBracket: Search = (line, next) => {
  const text = line.text.trimEnd();
  const open = text[text.length - 1];
  if (open !== "{" && open !== "[") return null;
  const own = text.length - text.trimStart().length;
  let start = line.to + 1;
  for (const below of next) {
    const indent = below.search(/\S/);
    if (indent >= 0 && indent <= own) return below[indent] === (open === "{" ? "}" : "]") ? { from: line.from + text.length, to: start + indent } : null;
    start += below.length + 1;
  }
  return null;
};

/** Everything below that is further in, for YAML. */
const byIndent: Search = (line, next) => {
  const own = line.text.search(/\S/);
  if (own < 0) return null;
  let start = line.to + 1;
  let end = 0;
  for (const below of next) {
    const indent = below.search(/\S/);
    if (indent >= 0 && indent <= own) break;
    start += below.length + 1;
    if (indent >= 0) end = start - 1;
  }
  return end ? { from: line.to, to: end } : null;
};

/** Folding without a parser, so that it also works in JSON Lines and in broken text. */
function folding(search: Search): Extension {
  const known = new WeakMap<Text, Map<number, Range | null>>();
  return foldService.of(({ doc }, at) => {
    let ranges = known.get(doc);
    if (!ranges) known.set(doc, (ranges = new Map()));
    let range = ranges.get(at);
    if (range === undefined) {
      const line = doc.lineAt(at);
      // Nothing follows the last line, and asking for what does would throw.
      range = line.length > 2000 || line.number === doc.lines ? null : search(line, doc.iterLines(line.number + 1, Math.min(doc.lines, line.number + MOST_LINES) + 1));
      ranges.set(at, range);
    }
    return range;
  });
}

export const bracketFolds = folding(byBracket);
export const indentFolds = folding(byIndent);

/** The marks at the side that fold and unfold. */
export const foldMarks: Extension = [
  codeFolding(),
  foldGutter({
    markerDOM: (open) => {
      const mark = document.createElement("span");
      mark.className = open ? "cm-fold-mark" : "cm-fold-mark closed";
      return mark;
    },
  }),
];

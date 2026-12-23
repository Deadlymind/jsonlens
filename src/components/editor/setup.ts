import { defaultKeymap } from "@codemirror/commands";
import { bracketMatching, foldKeymap, indentService, indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorState, RangeSetBuilder, countColumn, type Extension, type Line, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, placeholder, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { t } from "@/i18n";
import { insideText, paintFrom } from "@/lib/json/paint";
import { insideBlock, paintCsv, paintTypes, paintYaml } from "@/lib/json/paint-others";
import type { Token, Tone } from "@/lib/json/write";
import { bracketFolds, foldMarks, indentFolds } from "./folds";
import { marks } from "./marks";

export type Notation = "json" | "yaml" | "csv" | "types";

// ---- colours ----

const TONES = ["name", "text", "number", "bool", "null", "note"] as const satisfies readonly Tone[];
const colours = new Map<Tone, Decoration>(TONES.map((tone) => [tone, Decoration.mark({ class: `t-${tone}` })]));

type Painter = (text: Text, line: Line, from: number, to: number) => Token[];
const painters: Record<Notation, Painter> = {
  json: (text, line, from, to) => paintFrom(text.sliceString(from, to), from > line.from && insideText(text, line.from, from)),
  yaml: (text, line, from, to) => paintYaml(text.sliceString(from, to), line.length < 5000 && insideBlock((number) => text.line(number).text, line.number)),
  csv: (text, _, from, to) => paintCsv(text.sliceString(from, to)),
  types: (text, _, from, to) => paintTypes(text.sliceString(from, to)),
};

/** Colours for the part in sight and nothing else. A document of megabytes is as quick as one of a few lines. */
function painted(paint: Painter): Extension {
  const build = (view: EditorView): DecorationSet => {
    const builder = new RangeSetBuilder<Decoration>();
    const { doc } = view.state;
    for (const { from, to } of view.visibleRanges) {
      for (let at = from; at <= to; ) {
        const line = doc.lineAt(at);
        let start = Math.max(line.from, from);
        for (const { text, tone } of paint(doc, line, start, Math.min(line.to, to))) {
          const colour = colours.get(tone);
          if (colour && text) builder.add(start, start + text.length, colour);
          start += text.length;
        }
        at = line.to + 1;
      }
    }
    return builder.finish();
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) this.decorations = build(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

/** Where the rest of a wrapped line starts at most. Deeper down there would be no room for it on a phone. */
const DEEPEST = 24;

/** The rest of a wrapped line stands under its beginning, a little further in. */
const hanging: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.decorations = this.build(update.view);
    }
    build({ state, visibleRanges }: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      let last = -1;
      for (const { from, to } of visibleRanges) {
        for (let at = from; at <= to; ) {
          const line = state.doc.lineAt(at);
          if (line.from > last) {
            const space = /^\s*/.exec(line.text.slice(0, 200))?.[0] ?? "";
            const { tabSize } = state;
            const further = countColumn(space, tabSize) + 2;
            // The browser counts tab stops from the place where the rest stands, so with tabs that has to be one of them.
            const columns = Math.min(DEEPEST, space.includes("\t") ? Math.ceil(further / tabSize) * tabSize : further);
            builder.add(line.from, line.from, Decoration.line({ attributes: { style: `text-indent:-${columns}ch;padding-left:calc(${columns}ch + 6px)` } }));
            last = line.from;
          }
          at = line.to + 1;
        }
      }
      return builder.finish();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

// ---- words ----

/** What the editor itself says, in the language of the page. */
const phrases = () =>
  EditorState.phrases.of({
    Find: t("Find"),
    Replace: t("Replace"),
    next: t("next"),
    previous: t("previous"),
    all: t("all"),
    "match case": t("match case"),
    regexp: t("regexp"),
    "by word": t("by word"),
    replace: t("replace"),
    "replace all": t("replace all"),
    close: t("close"),
    "current match": t("current match"),
    "on line": t("on line"),
    "replaced match on line $": t("replaced match on line {line}", { line: "$" }),
    "replaced $ matches": t("replaced {count} matches", { count: "$" }),
    "Go to line": t("Go to line"),
    go: t("go"),
    "Selection deleted": t("Selection deleted"),
    "Folded lines": t("Folded lines"),
    "Unfolded lines": t("Unfolded lines"),
    to: t("to"),
    "folded code": t("folded code"),
    unfold: t("unfold"),
    "Fold line": t("Fold line"),
    "Unfold line": t("Unfold line"),
    "Control character": t("Control character"),
  });

// ---- the look ----

const look = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--ink)", fontSize: "var(--code-size, 13.5px)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--data)", fontStretch: "75%", fontVariantLigatures: "none", lineHeight: "1.62", overscrollBehavior: "contain" },
  ".cm-content": { padding: "8px 0 40px", caretColor: "var(--ink)" },
  ".cm-line": { padding: "0 12px 0 6px" },
  // Long lines slide under the numbers, so these need a ground of their own.
  ".cm-gutters": { backgroundColor: "var(--panel)", color: "var(--ink-2)", border: "0" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "3.4ch", padding: "0 2px 0 10px", fontVariantNumeric: "tabular-nums" },
  ".cm-foldGutter .cm-gutterElement": { width: "18px", cursor: "pointer" },
  ".cm-activeLine": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--ink) 5%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLineGutter": { color: "var(--ink)", fontWeight: "700" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ink)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "color-mix(in srgb, var(--accent) 34%, transparent)" },
  "&.cm-focused .cm-matchingBracket, .cm-matchingBracket": { backgroundColor: "transparent", boxShadow: "inset 0 0 0 1.5px var(--edge)" },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--accent) 16%, transparent)" },
  ".cm-searchMatch": { backgroundColor: "var(--changed-soft)", boxShadow: "inset 0 -2px 0 var(--changed)" },
  ".cm-searchMatch-selected": { backgroundColor: "var(--ink)" },
  ".cm-searchMatch-selected span": { color: "var(--ground)" },
  ".cm-chosen": { backgroundColor: "color-mix(in srgb, var(--accent) 20%, transparent)", boxShadow: "0 0 0 2px color-mix(in srgb, var(--accent) 20%, transparent)" },
  ".cm-chosen-line": { backgroundColor: "color-mix(in srgb, var(--accent) 12%, transparent)" },
  ".cm-found": { boxShadow: "inset 0 -2px 0 var(--accent)" },
  ".cm-fault-line": { backgroundColor: "var(--fault-soft)" },
  ".cm-fault": { boxShadow: "inset 0 -3px 0 var(--fault)" },
  ".cm-placeholder": { color: "var(--ink-2)" },
  ".cm-foldPlaceholder": { margin: "0 4px", padding: "0 7px", border: "0", borderRadius: "0", backgroundColor: "var(--deep-2)", color: "var(--ink)" },
  ".cm-panels": { backgroundColor: "var(--deep-1)", color: "var(--ink)", border: "0" },
  ".cm-panels-top": { borderBottom: "1px solid var(--line)" },
});

// ---- behaviour ----

const OPENS = /[{[]\s*$/;

/** A new line starts where the last one did, and further in after an opening bracket. */
const indentation = indentService.of((context, at) => {
  const { text } = context.lineAt(at, -1);
  const own = context.lineIndent(at, -1);
  return OPENS.test(text) ? own + context.unit : own;
});

const languages: Record<Notation, Extension> = {
  json: [painted(painters.json), bracketFolds],
  yaml: [painted(painters.yaml), indentFolds],
  csv: painted(painters.csv),
  types: [painted(painters.types), bracketFolds],
};

/** Everything that stays the same for as long as an editor lives. A part of a long text knows the number of its first line. */
export const baseFor = (firstLine: () => number): Extension => [
  highlightSpecialChars(),
  lineNumbers({ formatNumber: (line) => String(line + firstLine() - 1) }),
  foldMarks,
  drawSelection(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  bracketMatching(),
  highlightSelectionMatches(),
  indentation,
  search({ top: true }),
  // "all" in the search panel chooses every match.
  EditorState.allowMultipleSelections.of(true),
  keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]),
  marks,
  look,
];

export interface Manner {
  label: string;
  notation: Notation;
  wrap: boolean;
  /** One level of indentation. */
  unit: string;
  hint?: string;
  readOnly?: boolean;
}

/** What may change while an editor is open: the language of the page, line wrapping, the notation. */
export const mannerOf = ({ label, notation, wrap, unit, hint, readOnly = false }: Manner): Extension => [
  phrases(),
  languages[notation],
  indentUnit.of(unit),
  EditorState.tabSize.of(4),
  wrap ? [EditorView.lineWrapping, hanging] : [],
  hint ? placeholder(hint) : [],
  EditorState.readOnly.of(readOnly),
  // The tab stop is written out, so that every checker and screen reader knows that the text can be reached.
  EditorView.contentAttributes.of({ "aria-label": label, tabindex: "0", ...(readOnly ? { "aria-readonly": "true", inputmode: "none" } : null) }),
];

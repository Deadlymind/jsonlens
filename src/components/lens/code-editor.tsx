"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExt,
  type DecorationSet,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { cn } from "@/lib/utils";
import { t as translate } from "@/i18n";
import { useLocale } from "@/use-locale";

const editorPhrases = [
  "Find", "Replace", "next", "previous", "all", "match case", "regexp", "by word",
  "replace", "replace all", "close", "current match", "on line", "Go to line", "go",
  "Selection deleted", "Folded lines", "Unfolded lines", "to", "folded code", "unfold",
  "Fold line", "Unfold line", "Control character",
];

function editorLabels(ariaLabel: string, placeholder?: string): Extension {
  const phrases = Object.fromEntries(editorPhrases.map((key) => [key, translate(key)]));
  phrases["replaced match on line $"] = translate("replaced match on line {line}", { line: "$" });
  phrases["replaced $ matches"] = translate("replaced {count} matches", { count: "$" });
  const hint = placeholder && translate(placeholder);
  return [
    EditorState.phrases.of(phrases),
    hint ? placeholderExt(hint) : [],
    EditorView.contentAttributes.of({ "aria-label": translate(ariaLabel), spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
  ];
}

export type EditorLanguage = "json" | "yaml" | "csv" | "typescript" | "text";

export interface CodeEditorHandle {
  /** Move the cursor to a character offset, scroll it into view and focus the editor. */
  focusAt(offset: number): void;
}

interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language: EditorLanguage;
  readOnly?: boolean;
  wrap?: boolean;
  /** Character offset of a syntax error to highlight, or null. */
  errorOffset?: number | null;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  ref?: Ref<CodeEditorHandle>;
}

const highlight = HighlightStyle.define([
  { tag: t.propertyName, color: "var(--syn-key)" },
  { tag: [t.string, t.special(t.string)], color: "var(--syn-string)" },
  { tag: t.number, color: "var(--syn-number)" },
  { tag: [t.bool, t.keyword, t.atom], color: "var(--syn-bool)" },
  { tag: t.null, color: "var(--syn-null)" },
  { tag: [t.typeName, t.className, t.definition(t.typeName)], color: "var(--syn-number)" },
  { tag: [t.comment, t.meta], color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: [t.punctuation, t.separator, t.bracket, t.operator], color: "var(--muted-foreground)" },
  { tag: t.invalid, color: "var(--destructive)" },
]);

const external = Annotation.define<boolean>();
const setError = StateEffect.define<number | null>();

const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setError)) {
        const offset = effect.value;
        if (offset === null || tr.state.doc.length === 0) return Decoration.none;
        const pos = Math.min(Math.max(offset, 0), tr.state.doc.length);
        const line = tr.state.doc.lineAt(pos);
        const ranges = [Decoration.line({ class: "cm-error-line" }).range(line.from)];
        if (pos < line.to) ranges.push(Decoration.mark({ class: "cm-error-mark" }).range(pos, pos + 1));
        return Decoration.set(ranges);
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** CodeMirror keeps every line break as one character: an offset into CRLF text is one too many per CRLF before it. */
function toDocOffset(text: string, offset: number): number {
  let shift = 0;
  for (let i = text.indexOf("\r\n"); i !== -1 && i < offset; i = text.indexOf("\r\n", i + 2)) shift++;
  return offset - shift;
}

function languageExtension(language: EditorLanguage): Extension {
  switch (language) {
    case "json":
      return json();
    case "yaml":
      return yaml();
    case "typescript":
      return javascript({ typescript: true });
    default:
      return [];
  }
}

/** A CodeMirror 6 editor with line numbers, folding, search (Ctrl+F) and theme-aware colours. */
export function CodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  wrap = false,
  errorOffset = null,
  placeholder,
  ariaLabel,
  className,
  ref,
}: CodeEditorProps) {
  const lang = useLocale();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const shownRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const initial = useRef({ value, language, readOnly, wrap });
  const compartments = useRef({ language: new Compartment(), readOnly: new Compartment(), wrap: new Compartment(), labels: new Compartment() });

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const init = initial.current;
    const c = compartments.current;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: init.value,
        extensions: [
          lineNumbers(),
          foldGutter(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          drawSelection(),
          history(),
          bracketMatching(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxHighlighting(highlight),
          errorField,
          // Tab is deliberately not bound, so keyboard users can always tab out of the editor.
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap]),
          c.language.of(languageExtension(init.language)),
          c.readOnly.of(EditorState.readOnly.of(init.readOnly)),
          c.wrap.of(init.wrap ? EditorView.lineWrapping : []),
          c.labels.of([]),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (update.transactions.some((tr) => tr.annotation(external))) return;
            const next = update.state.doc.toString();
            shownRef.current = next;
            onChangeRef.current?.(next);
          }),
        ],
      }),
    });
    viewRef.current = view;
    shownRef.current = init.value;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || value === shownRef.current) return;
    shownRef.current = value;
    // CodeMirror stores CRLF as one character, so the new document can be shorter than `value`:
    // a cursor clamped to value.length pointed outside the document and the editor crashed.
    const insert = view.state.toText(value);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert },
      selection: { anchor: Math.min(view.state.selection.main.anchor, insert.length) },
      annotations: external.of(true),
    });
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.current.labels.reconfigure(editorLabels(ariaLabel, placeholder)) });
  }, [lang, ariaLabel, placeholder]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.current.language.reconfigure(languageExtension(language)) });
  }, [language]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.current.readOnly.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.current.wrap.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  useEffect(() => {
    // `value` is a dependency so the mark is re-applied after the text is replaced.
    viewRef.current?.dispatch({ effects: setError.of(errorOffset === null ? null : toDocOffset(value, errorOffset)) });
  }, [errorOffset, value]);

  useImperativeHandle(
    ref,
    () => ({
      focusAt(offset: number) {
        const view = viewRef.current;
        if (!view) return;
        const pos = Math.min(Math.max(toDocOffset(shownRef.current, offset), 0), view.state.doc.length);
        view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
        view.focus();
      },
    }),
    [],
  );

  return <div ref={hostRef} dir="ltr" translate="no" className={cn("min-h-0 min-w-0 overflow-hidden", className)} />;
}

"use client";
import { history, historyKeymap } from "@codemirror/commands";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { t } from "@/i18n";
import { patchBetween } from "@/lib/json/patches";
import { useLocale } from "@/use-locale";
import { setMarks } from "./marks";
import { baseFor, mannerOf, type Notation } from "./setup";

/** Longer texts are still worked with, but only their beginning is shown. */
const MOST = 8_000_000;
const SHOWN = 100_000;
const one = () => 1;

export interface FieldHandle {
  /** Go to a place, mark it, and give the editor the keyboard. */
  show: (from: number, to?: number) => void;
}

interface FieldProps {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  notation: Notation;
  hint?: string;
  wrap?: boolean;
  unit?: string;
  /** Where the text is broken. */
  fault?: number | null;
  readOnly?: boolean;
  ref?: Ref<FieldHandle>;
}

/** An editor for a text of its own, such as one side of a comparison. */
export default function CodeField({ label, value, onChange, notation, hint, wrap = false, unit = "  ", fault = null, readOnly = false, ref }: FieldProps) {
  const lang = useLocale();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  /** Texts that this field sent and that may still come back. Only another text is news. */
  const sent = useRef<string[]>([]);
  const long = value.length > MOST;
  const shown = long ? value.slice(0, SHOWN) : value;
  const manner = useMemo(() => ({ label, notation, hint, wrap, unit, readOnly: readOnly || long, lang }), [label, notation, hint, wrap, unit, readOnly, long, lang]);

  const changed = useEffectEvent((text: string) => {
    sent.current.push(text);
    onChange?.(text);
  });
  const start = useEffectEvent((parent: HTMLElement, settings: Compartment) => {
    sent.current = [value];
    return new EditorView({
      parent,
      state: EditorState.create({
        doc: shown,
        extensions: [
          settings.of(mannerOf(manner)),
          // The open document has its own way back, for text, tree and table alike. A field like this one stands alone.
          history(),
          keymap.of(historyKeymap),
          baseFor(one),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.isUserEvent("told"))) changed(update.state.doc.toString());
          }),
        ],
      }),
    });
  });

  const settings = useRef<Compartment | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const own = new Compartment();
    settings.current = own;
    const editor = start(host.current, own);
    view.current = editor;
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, []);

  useEffect(() => {
    if (settings.current) view.current?.dispatch({ effects: settings.current.reconfigure(mannerOf(manner)) });
  }, [manner]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const back = sent.current.lastIndexOf(value);
    if (back >= 0) {
      sent.current.splice(0, back);
      return;
    }
    sent.current = [value];
    const patch = patchBetween(editor.state.doc.toString(), shown);
    if (patch) editor.dispatch({ changes: patch, userEvent: "told" });
  }, [value, shown]);

  useEffect(() => {
    view.current?.dispatch({ effects: setMarks.of({ faults: fault === null ? [] : [fault] }) });
  }, [fault, value]);

  useImperativeHandle(ref, () => ({
    show: (from, to = from) => {
      const editor = view.current;
      if (!editor) return;
      const { length } = editor.state.doc;
      const at = Math.min(length, from);
      editor.dispatch({ selection: { anchor: at }, effects: [EditorView.scrollIntoView(at, { y: "center" }), setMarks.of({ chosen: to > from ? { from: at, to: Math.min(length, to) } : null })] });
      editor.focus();
    },
  }));

  return (
    <>
      {long ? <p className="part-bar">{t("Only the beginning of this text is shown. All of it is used.")}</p> : null}
      <div ref={host} className="code-host" />
    </>
  );
}

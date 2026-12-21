"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { engine } from "@/lib/json/client";
import type { DocStats } from "@/lib/json/transform";
import type { TreeState } from "@/lib/json/types";
import type { JsonError } from "@/lib/json/validate";
import { locale } from "@/i18n";
import { sampleText, useSampleText, type DocumentInput } from "./sample-text";

export type DocStatus =
  | { phase: "empty" }
  | { phase: "valid"; stats: DocStats; bytes: number; ms: number }
  | { phase: "invalid"; error: JsonError; bytes: number }
  | { phase: "failed"; message: string };

/**
 * The document being inspected. The text lives on the main thread (the editor
 * needs it); every change is sent to the worker, debounced, which parses it and
 * rebuilds the tree.
 */
export function useDocument(initialText: string, isSample = false) {
  const [input, setInput] = useState<DocumentInput>(() => isSample ? { seed: initialText } : initialText);
  const text = useSampleText(input);
  const sample = typeof input === "string" ? null : text;
  const [status, setStatus] = useState<DocStatus>({ phase: "empty" });
  const [busy, setBusy] = useState(initialText.trim() !== "");
  const [tree, setTree] = useState<TreeState>({ rowCount: 0, version: 0 });
  const [docVersion, setDocVersion] = useState(0);
  const textRef = useRef(text);
  const sentRef = useRef<string | null>(null);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const sync = useCallback(() => {
    const current = textRef.current;
    if (sentRef.current === current) return;
    sentRef.current = current;
    const mine = ++seq.current;
    setBusy(true);
    engine()
      .call("load", { text: current })
      .then((res) => {
        if (mine !== seq.current) return;
        setBusy(false);
        setTree(res.tree);
        if (res.ok) {
          setStatus({ phase: "valid", stats: res.stats, bytes: res.bytes, ms: res.ms });
          setDocVersion((v) => v + 1);
        } else if (current.trim() === "") {
          setStatus({ phase: "empty" });
        } else {
          setStatus({ phase: "invalid", error: res.error, bytes: res.bytes });
        }
      })
      .catch((err: Error) => {
        if (mine !== seq.current) return;
        setBusy(false);
        sentRef.current = null;
        setStatus({ phase: "failed", message: err.message });
      });
  }, []);

  /** Replace the text. Typing is debounced; file loads and tool results pass `immediate`. */
  const setText = useCallback(
    (next: DocumentInput, immediate = false) => {
      textRef.current = typeof next === "string" ? next : sampleText(next.seed, locale());
      setInput(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(sync, immediate ? 0 : 250);
    },
    [sync],
  );

  /** Make sure the worker has the latest text before asking it to act on the document. */
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    sync();
  }, [sync]);

  useEffect(() => {
    timer.current = setTimeout(sync, 0);
    return () => clearTimeout(timer.current);
  }, [sync]);

  useEffect(() => {
    if (sample !== null && textRef.current !== sample) {
      textRef.current = sample;
      clearTimeout(timer.current);
      timer.current = setTimeout(sync, 0);
    }
  }, [sample, sync]);

  return { text, setText, flush, status, busy, tree, setTree, docVersion };
}

export type DocumentState = ReturnType<typeof useDocument>;

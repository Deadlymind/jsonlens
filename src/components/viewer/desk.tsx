"use client";
import { createContext, use, useEffect, useMemo, useState } from "react";
import type { DocState, JsonDocument } from "@/lib/document";
import type { Engine } from "@/lib/engine";
import type { Detail, Session, Zoom } from "@/lib/json/session";
import type { Ask } from "@/lib/protocol";

export type Tool = "inspect" | "table" | "compare" | "convert" | "schema";

/** What the dialog for a value is opened with: the selected value, or a place for a new one. */
export type ValueRequest = { do: "change"; detail: Detail; content: string } | { do: "add"; parent: Detail; at: number };

/** What every part of the workspace may use. */
export interface Desk {
  doc: JsonDocument;
  tool: Tool;
  go: (tool: Tool) => void;
  /** Open the dialog for a value. */
  askValue: (request: ValueRequest) => void;
  /** The branch that fills the map. */
  zoom: Zoom | null;
  setZoom: (zoom: Zoom | null) => void;
  /** Go to a place in the text, with the keyboard. */
  showText: (offset: number) => void;
}

const Context = createContext<Desk | null>(null);
export const DeskProvider = Context;

export function useDesk(): Desk {
  const desk = use(Context);
  if (!desk) throw new Error("This part belongs inside the workspace.");
  return desk;
}

type Input<K extends Ask> = Parameters<Session[K]>;
type Answer<K extends Ask> = ReturnType<Session[K]>;

/**
 * Ask an engine something that is shown. A small document answers while the page is drawn, a large one a moment later.
 * `stamp` is an object that is another one as soon as the answer could be another one. While it is null the last answer
 * stays, so nothing flickers when a text is read again. The input has to stay the same object for the same question.
 * `of` names what is asked about: an answer about something else is forgotten at once, and never shown under the new name.
 */
export function useAnswer<K extends Ask>(engine: Engine, stamp: object | null, name: K, input: Input<K> | null, of = ""): Answer<K> | null {
  const { near } = engine;
  const now = useMemo(() => {
    if (!near || !stamp || !input) return null;
    try {
      return { answer: engine.now(name, ...input), of };
    } catch {
      // The document is too much for this question. Whoever changed it hears about it.
      return null;
    }
  }, [engine, near, stamp, name, input, of]);
  const [last, setLast] = useState<{ answer: Answer<K>; of: string } | null>(null);
  if (now && now !== last) setLast(now);
  // Nothing to ask means nothing to know: an old answer must not come back for a moment with the next question.
  else if (last && (!input || last.of !== of)) setLast(null);

  useEffect(() => {
    if (near || !stamp || !input) return;
    let wanted = true;
    engine.ask(name, ...input).then(
      (answer) => {
        if (wanted) setLast({ answer, of });
      },
      () => undefined,
    );
    return () => {
      wanted = false;
    };
  }, [engine, near, stamp, name, input, of]);

  const held = now ?? last;
  return input && held?.of === of ? held.answer : null;
}

/** The state of the document as a stamp: null while the text is being read again. */
export const stampOf = (state: DocState): DocState | null => (state.reading || !state.summary ? null : state);

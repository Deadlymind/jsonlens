"use client";
import { useEffect, useMemo, useState } from "react";
import type { JsonDocument } from "@/lib/document";
import type { InferOptions } from "@/lib/json/schema";
import type { Session } from "@/lib/json/session";
import { useEngine } from "@/lib/use-close";
import { useDocument } from "@/lib/use-document";
import { pathLabel, sayFault } from "@/lib/words";
import { stampOf, useAnswer } from "./desk";

type Outcome = ReturnType<Session["check"]>;
export type Report = Exclude<Outcome, { error: object }>;
export type ReportFault = Report["faults"][number];

export interface Check {
  /** Null while there is no schema, or no document that can be checked. */
  outcome: Outcome | null;
  report: Report | null;
}

/** Every fault as a line of plain text, for the clipboard. */
export const faultLines = (report: Report | null) => (report?.faults ?? []).map((fault) => `${pathLabel(fault.path)}: ${sayFault(fault)}`).join("\n");

/** Checks the open document against a schema, again after every change of either of them. */
export function useCheck(doc: JsonDocument, schema: string, active: boolean): Check {
  const state = useDocument(doc);
  const ready = active && schema.trim() !== "" && state.length > 0 && state.summary !== null && !state.summary.faultCount;
  const input = useMemo((): [{ schema: string }] => [{ schema }], [schema]);
  const outcome = useAnswer(doc.engine, stampOf(state), "check", ready ? input : null);
  return { outcome, report: outcome && outcome.error === null ? outcome : null };
}

/**
 * The schema of the document as it was opened. For as long as nobody writes another one it is what the document is
 * checked against, so every change that bends the shape of the data shows up.
 */
export function useOwnSchema(doc: JsonDocument, options: InferOptions, active: boolean): string {
  const engine = useEngine();
  const { opened, hint } = doc.meta;
  const unchanged = doc.text === opened;
  const [last, setLast] = useState<{ of: string; text: string } | null>(null);
  const done = last !== null && last.of === opened;
  useEffect(() => {
    if (!active || done) return;
    let current = true;
    const write = async () => {
      if (unchanged) {
        await doc.settled();
        return doc.engine.ask("infer", { options });
      }
      await engine.open(opened, hint, 1);
      return engine.ask("infer", { options });
    };
    write().then(
      (text) => {
        if (current) setLast({ of: opened, text });
      },
      () => {
        // A broken document has no shape yet.
        if (current) setLast({ of: opened, text: "" });
      },
    );
    return () => {
      current = false;
    };
  }, [doc, engine, opened, hint, unchanged, options, active, done]);
  return done ? last.text : "";
}

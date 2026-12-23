"use client";
import { useEffect, useMemo, useState } from "react";
import { Engine, readCsv, readYaml } from "@/lib/engine";
import type { Exported } from "@/lib/json/session";
import { EngineError, troubleOf, type Trouble } from "@/lib/protocol";
import { useEngine } from "@/lib/use-close";
import type { Conversion } from "./work";

export interface Converted {
  /** Null while there is nothing to convert, or nothing yet in this notation. */
  output: Exported | null;
  trouble: Trouble | null;
  /** Where the input is broken. */
  fault: number | null;
  busy: boolean;
  /** The result for exactly this input, also while the one before is still on screen. Null when there is no input. */
  finish: () => Promise<Exported | null>;
}

/** The offset of a line and a column that a parser named. */
function offsetOf(text: string, line: number, column = 1): number {
  let at = 0;
  for (let k = 1; k < line; k++) {
    const next = text.indexOf("\n", at);
    if (next < 0) break;
    at = next + 1;
  }
  return Math.min(text.length, at + Math.max(0, column - 1));
}

async function convert(engine: Engine, { input, from, to, reading, writing }: Conversion, version: number): Promise<Exported> {
  const { text, name } = input;
  const json = from === "yaml" ? await readYaml(text) : from === "csv" ? await readCsv(text, reading) : { text, notes: [] };
  const { faults } = await engine.open(json.text, from === "json" && /\.(jsonl|ndjson)$/i.test(name) ? "lines" : "auto", version);
  if (faults[0]) throw new EngineError({ kind: "possible", said: faults[0].said, fault: faults[0] });
  const written = await engine.ask("export", { format: to, options: writing });
  return { ...written, notes: [...json.notes, ...written.notes] };
}

let versions = 0;

/** Converts a text a moment after it stops changing. */
export function useConversion({ input: { name, text }, from, to, reading, writing }: Conversion, active: boolean): Converted {
  const engine = useEngine();
  const conversion = useMemo((): Conversion => ({ input: { name, text }, from, to, reading, writing }), [name, text, from, to, reading, writing]);
  const [last, setLast] = useState<{ wanted: Conversion; output: Exported | null; trouble: Trouble | null } | null>(null);
  const missing = !text.trim();
  const done = last?.wanted === conversion;

  useEffect(() => {
    if (!active || missing || done) return;
    let current = true;
    const timer = setTimeout(
      () => {
        convert(engine, conversion, ++versions).then(
          (output) => {
            if (current) setLast({ wanted: conversion, output, trouble: null });
          },
          (error: unknown) => {
            if (current) setLast({ wanted: conversion, output: null, trouble: error instanceof EngineError ? error.trouble : troubleOf(error) });
          },
        );
      },
      text.length < 60_000 ? 0 : 250,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [engine, conversion, text, active, missing, done]);

  const finish = async () => {
    if (missing) return null;
    if (done && last.output) return last.output;
    const own = new Engine();
    try {
      return await convert(own, conversion, ++versions);
    } finally {
      own.close();
    }
  };

  // While the next answer is on its way the last one stays, but never under the name of another notation.
  const { wanted, output, trouble } = last ?? {};
  const fits = !missing && wanted !== undefined && wanted.to === to && wanted.from === from;
  return {
    output: fits ? (output ?? null) : null,
    trouble: fits && done ? (trouble ?? null) : null,
    fault: !fits || !done || !trouble ? null : trouble.fault ? trouble.fault.offset : trouble.line === undefined ? null : offsetOf(text, trouble.line, trouble.column),
    busy: active && !missing && !done,
    finish,
  };
}

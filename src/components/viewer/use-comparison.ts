"use client";
import { useEffect, useMemo, useState } from "react";
import { Engine } from "@/lib/engine";
import type { Session } from "@/lib/json/session";
import { EngineError, troubleOf, type Trouble } from "@/lib/protocol";
import { useEngine } from "@/lib/use-close";
import type { Comparison } from "./work";

export type Outcome = ReturnType<Session["compare"]>;

export interface Compared {
  engine: Engine;
  /** Null while one of the two texts is still missing. */
  outcome: Outcome | null;
  trouble: Trouble | null;
  busy: boolean;
  /** The steps from one of the texts that are there now to the other. Null when they cannot be compared. */
  patch: () => Promise<string | null>;
}

/** Compares two texts a moment after they stop changing. Large ones are compared in the background. */
export function useComparison({ left, right, full, byPosition }: Comparison, active: boolean): Compared {
  const engine = useEngine();
  const [last, setLast] = useState<{ wanted: object; outcome: Outcome | null; trouble: Trouble | null } | null>(null);
  const wanted = useMemo(() => ({ left: left.text, right: right.text, options: { full, byPosition } }), [left.text, right.text, full, byPosition]);
  const missing = !left.text.trim() || !right.text.trim();
  const done = last?.wanted === wanted;

  useEffect(() => {
    if (!active || missing || done) return;
    let current = true;
    const size = wanted.left.length + wanted.right.length;
    const timer = setTimeout(
      () => {
        engine.fit(size);
        engine.ask("compare", wanted).then(
          (outcome) => {
            if (current) setLast({ wanted, outcome, trouble: null });
          },
          (error: unknown) => {
            if (current) setLast({ wanted, outcome: null, trouble: error instanceof EngineError ? error.trouble : troubleOf(error) });
          },
        );
      },
      size < 60_000 ? 0 : 250,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [engine, wanted, active, missing, done]);

  const patch = async () => {
    if (missing) return null;
    const own = done ? engine : new Engine();
    try {
      if (!done) own.fit(wanted.left.length + wanted.right.length);
      const outcome = done ? last.outcome : await own.ask("compare", wanted);
      return outcome && !outcome.errors[0] && !outcome.errors[1] ? await own.ask("patch") : null;
    } finally {
      if (!done) own.close();
    }
  };

  return { engine, outcome: missing ? null : (last?.outcome ?? null), trouble: missing ? null : (last?.trouble ?? null), busy: active && !missing && !done, patch };
}

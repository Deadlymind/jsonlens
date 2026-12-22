"use client";
import { useEffect, useRef, useState } from "react";
import { Engine } from "./engine";

/** Lets go of a document or an engine when its page is left, together with what the worker keeps for it. */
export function useClose(thing: { close: () => void }): void {
  const timer = useRef(0);
  useEffect(() => {
    // React may take a part of the page away and put it back at once. That must not close anything.
    window.clearTimeout(timer.current);
    return () => {
      timer.current = window.setTimeout(() => thing.close(), 0);
    };
  }, [thing]);
}

/** An engine of its own for one tool, for as long as its page is open. */
export function useEngine(): Engine {
  const [engine] = useState(() => new Engine());
  useClose(engine);
  return engine;
}

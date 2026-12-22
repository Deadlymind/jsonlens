"use client";
import { useSyncExternalStore } from "react";
import type { SheetName } from "./sheets";

const WIDE = "(min-width: 1100px)";
const MIDDLE = "(min-width: 640px)";

function listen(changed: () => void) {
  const queries = [matchMedia(WIDE), matchMedia(MIDDLE)];
  for (const query of queries) query.addEventListener("change", changed);
  return () => {
    for (const query of queries) query.removeEventListener("change", changed);
  };
}
const now = (): SheetName => (matchMedia(WIDE).matches ? "wide" : matchMedia(MIDDLE).matches ? "middle" : "phone");
const atFirst = (): SheetName => "wide";

/** Which of the three sheets the page shows. The same widths as in home.css. */
export const useSheet = (): SheetName => useSyncExternalStore(listen, now, atFirst);

"use client";
import { useEffect, useState } from "react";

/** A part that is fetched once the page stands. Null until it is there. `load` has to stay the same function. */
export function useLate<T>(load: () => Promise<T>): T | null {
  const [late, setLate] = useState<{ part: T } | null>(null);
  useEffect(() => {
    let wanted = true;
    load().then(
      (part) => {
        if (wanted) setLate({ part });
      },
      () => undefined,
    );
    return () => {
      wanted = false;
    };
  }, [load]);
  return late?.part ?? null;
}

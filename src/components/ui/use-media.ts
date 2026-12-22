"use client";
import { useCallback, useSyncExternalStore } from "react";

const never = () => false;

/** Whether a media query fits right now. Always false in the first picture, which is drawn without a window. */
export function useMedia(query: string): boolean {
  const listen = useCallback(
    (changed: () => void) => {
      const list = matchMedia(query);
      list.addEventListener("change", changed);
      return () => list.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(listen, () => matchMedia(query).matches, never);
}

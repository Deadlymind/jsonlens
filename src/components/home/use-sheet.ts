"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import type { Point, SheetName } from "./sheets";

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

/** The size of an element in whole pixels, once it stopped changing. Null until it was measured. */
export function useSize(element: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    let timer = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setSize((old) => (old?.width === width && old.height === height ? old : { width, height })), 90);
    });
    observer.observe(target);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [element]);
  return size;
}

/** Moves an element after a place, with a little weight. Places are shares of the sheet. */
export function useGlide(element: RefObject<HTMLElement | null>): (to: Point, atOnce?: boolean) => void {
  const move = useRef<{ x: number; y: number; to: Point; frame: number; time: number } | null>(null);
  useEffect(
    () => () => {
      if (move.current) cancelAnimationFrame(move.current.frame);
    },
    [],
  );
  return useCallback(
    (to, atOnce = false) => {
      const target = element.current;
      if (!target) return;
      const put = (x: number, y: number) => {
        target.style.setProperty("--x", x.toFixed(5));
        target.style.setProperty("--y", y.toFixed(5));
      };
      const style = getComputedStyle(target);
      const state = (move.current ??= { x: Number(style.getPropertyValue("--x")), y: Number(style.getPropertyValue("--y")), to, frame: 0, time: 0 });
      state.to = to;
      if (atOnce || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        cancelAnimationFrame(state.frame);
        Object.assign(state, { x: to.x, y: to.y, frame: 0 });
        put(to.x, to.y);
        return;
      }
      if (state.frame) return;
      const step = (time: number) => {
        // The same speed on every screen: about 90 % of the way in 100 milliseconds.
        const part = 1 - Math.exp(-Math.min(50, time - (state.time || time - 16)) / 42);
        state.time = time;
        state.x += (state.to.x - state.x) * part;
        state.y += (state.to.y - state.y) * part;
        const there = Math.abs(state.to.x - state.x) + Math.abs(state.to.y - state.y) < 0.0004;
        if (there) Object.assign(state, { x: state.to.x, y: state.to.y });
        put(state.x, state.y);
        state.frame = there ? 0 : requestAnimationFrame(step);
        if (there) state.time = 0;
      };
      state.frame = requestAnimationFrame(step);
    },
    [element],
  );
}

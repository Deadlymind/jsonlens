"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export interface Virtual {
  /** Goes on the element that scrolls. It may come and go. */
  attach: (element: HTMLDivElement | null) => void;
  box: RefObject<HTMLDivElement | null>;
  element: HTMLDivElement | null;
  /** The rows to draw: from this one up to, but not including, that one. */
  from: number;
  to: number;
  /** Bring a row into sight. Does nothing when it already is. */
  show: (index: number, place?: "nearest" | "center") => void;
  /** How many rows fit, for Page up and Page down. */
  page: number;
}

/** Rows of one height, of which only those in sight exist. `guess` is how many are drawn before the height is known. */
export function useVirtual(count: number, rowHeight: number, { guess = 40, head = 0 }: { guess?: number; head?: number } = {}): Virtual {
  const box = useRef<HTMLDivElement>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((next: HTMLDivElement | null) => {
    box.current = next;
    setElement(next);
  }, []);
  const [view, setView] = useState({ top: 0, height: guess * rowHeight });

  useEffect(() => {
    if (!element) return;
    let frame = 0;
    const measure = () => {
      const { scrollTop: top, clientHeight: height } = element;
      setView((old) => (old.top === top && old.height === height ? old : { top, height }));
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(later);
    observer.observe(element);
    element.addEventListener("scroll", later, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener("scroll", later);
    };
  }, [element]);

  const show: Virtual["show"] = (index, place = "nearest") => {
    const list = box.current;
    if (!list) return;
    const top = index * rowHeight;
    const { scrollTop, clientHeight } = list;
    const room = clientHeight - head;
    if (top >= scrollTop && top + rowHeight <= scrollTop + room) return;
    list.scrollTop = place === "center" ? top - (room - rowHeight) / 2 : top < scrollTop ? top : top + rowHeight - room;
  };

  const spare = 12;
  const from = Math.max(0, Math.min(count, Math.floor(view.top / rowHeight)) - spare);
  const to = Math.min(count, Math.ceil((view.top + view.height) / rowHeight) + spare);
  return { attach, box, element, from, to, show, page: Math.max(1, Math.floor((view.height - head) / rowHeight) - 1) };
}

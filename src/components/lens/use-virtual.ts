"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Fixed-row-height windowing for a scroll container. */
export function useVirtual(rowCount: number, rowHeight: number, overscan = 12) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // The scroll container can appear after the first render (the diff list only exists once there is a
  // result), so it is tracked in state and measured whenever it changes.
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node;
    setEl(node);
  }, []);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const frame = useRef(0);

  useEffect(() => {
    if (!el) return;
    const measure = () => {
      setHeight(el.clientHeight);
      setScrollTop(el.scrollTop);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [el]);

  const onScroll = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (containerRef.current) setScrollTop(containerRef.current.scrollTop);
    });
  }, []);

  const scrollToIndex = useCallback(
    (index: number, align: "nearest" | "center" = "nearest") => {
      const el = containerRef.current;
      if (!el) return;
      const top = index * rowHeight;
      const view = el.clientHeight;
      if (align === "center") el.scrollTop = Math.max(0, top - view / 2 + rowHeight / 2);
      else if (top < el.scrollTop) el.scrollTop = top;
      else if (top + rowHeight > el.scrollTop + view) el.scrollTop = top + rowHeight - view;
    },
    [rowHeight],
  );

  const maxStart = Math.max(0, rowCount - 1);
  const start = Math.min(maxStart, Math.max(0, Math.floor(scrollTop / rowHeight) - overscan));
  const end = Math.min(rowCount, Math.ceil((scrollTop + height) / rowHeight) + overscan);

  return { containerRef: attach, onScroll, scrollToIndex, start, end, totalHeight: rowCount * rowHeight };
}

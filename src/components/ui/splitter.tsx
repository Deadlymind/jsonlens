"use client";
import { useRef } from "react";

/** The edge between two panes. It is dragged, or moved with the arrow keys; a double click puts it back. */
export function Splitter({ label, value, least, most, usual, onMove }: { label: string; value: number; least: number; most: number; usual: number; onMove: (value: number) => void }) {
  const held = useRef(false);
  const move = (next: number) => onMove(Math.min(most, Math.max(least, next)));
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={Math.round(least * 100)}
      aria-valuemax={Math.round(most * 100)}
      aria-valuenow={Math.round(value * 100)}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault();
        held.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const box = held.current ? event.currentTarget.parentElement?.getBoundingClientRect() : null;
        if (!box) return;
        const share = (event.clientX - box.left) / box.width;
        move(document.documentElement.dir === "rtl" ? 1 - share : share);
      }}
      onPointerUp={() => {
        held.current = false;
      }}
      onPointerCancel={() => {
        held.current = false;
      }}
      onDoubleClick={() => onMove(usual)}
      onKeyDown={(event) => {
        const way = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!way) return;
        event.preventDefault();
        move(value + (document.documentElement.dir === "rtl" ? -way : way) * 0.02);
      }}
    />
  );
}

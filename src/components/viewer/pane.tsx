"use client";
import { Maximize2, Minimize2 } from "lucide-react";
import type { ReactNode } from "react";

export type PaneName = "text" | "tree" | "map" | "faults";

/** One of the views side by side: a quiet head with its tools, and the view itself. */
export function Pane({ name, title, tools, only, onOnly, children }: { name: PaneName; title: ReactNode; tools?: ReactNode; only?: PaneName | null; onOnly?: (name: PaneName | null) => void; children: ReactNode }) {
  const alone = only === name;
  return (
    <section className="pane" data-part={name} aria-labelledby={`pane-${name}`}>
      <div className="pane-head">
        <h2 id={`pane-${name}`}>{title}</h2>
        {tools}
        {onOnly ? (
          <button type="button" className="icon-btn pane-only" aria-label={alone ? "Show all views" : "Show only this view"} title={alone ? "Show all views" : "Show only this view"} aria-pressed={alone} onClick={() => onOnly(alone ? null : name)}>
            {alone ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

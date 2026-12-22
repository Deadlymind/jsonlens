"use client";
import { Ellipsis, PenLine } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { blockTone } from "@/components/map/layers";
import { Menu } from "@/components/ui/menu";
import { t } from "@/i18n";
import { ARRAY } from "@/lib/json/scan";
import type { Crumb } from "@/lib/json/session";
import { useDocument } from "@/lib/use-document";
import { factsLabel, holdsLabel, kindLabel, numberLabel, shareLabel, sizeLabel } from "@/lib/words";
import { changeValue } from "./actions";
import { useDesk } from "./desk";
import { ValueItems } from "./value-menu";

interface StepProps {
  trail: readonly Crumb[];
  depth: number;
  whole: string;
  onChoose: (node: number) => void;
}

/** One block of the path, with everything that lies further in inside of it. */
function Step({ trail, depth, whole, onChoose }: StepProps) {
  const { node, name, order, title, kind } = trail[depth];
  const last = depth === trail.length - 1;
  const tone = kind > ARRAY ? `is-${blockTone(kind)}` : `is-deep-${Math.min(4, depth + 1)}`;
  return (
    <div className={`path-step ${tone}`}>
      <button type="button" aria-current={last ? "location" : undefined} onClick={() => onChoose(node)}>
        {depth === 0 ? whole : (name ?? numberLabel(order))}
        {title ? <span>{title}</span> : null}
      </button>
      {last ? null : <Step trail={trail} depth={depth + 1} whole={whole} onChoose={onChoose} />}
    </div>
  );
}

/** The way to the selected value as blocks inside each other: the map, cut through at one place. */
export function PathBar({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const { doc } = desk;
  const { selection, name, version } = useDocument(doc);
  const strip = useRef<HTMLDivElement>(null);
  const deepest = selection?.trail.at(-1)?.node;

  // The end of a long path says the most.
  useEffect(() => {
    const element = strip.current;
    if (element && deepest !== undefined) element.scrollLeft = element.scrollWidth;
  }, [deepest]);

  return (
    <div className="band">
      <nav className="path" aria-label="Path of the selected value">
        <div ref={strip} className="path-strip data" dir="ltr" data-user-content="" translate="no">
          {selection ? <Step trail={selection.trail} depth={0} whole={name || t("whole document")} onChoose={(node) => void doc.select({ node, start: 0, version }, "path")} /> : null}
        </div>
      </nav>
      {selection ? (
        <>
          <p className="path-facts" data-user-content="">
            {factsLabel([selection.kind <= ARRAY ? holdsLabel(selection.kind, selection.count) : kindLabel(selection.kind), sizeLabel(selection.bytes), shareLabel(selection.share)])}
          </p>
          <div className="path-tools">
            <button type="button" className="icon-btn" aria-label="Change the value" title="Change the value" onClick={() => void changeValue(desk)}>
              <PenLine size={18} aria-hidden="true" />
            </button>
            <Menu label="More for this value" className="icon-btn" button={<Ellipsis size={20} aria-hidden="true" />} end>
              <ValueItems from="path" />
            </Menu>
          </div>
        </>
      ) : (
        <p className="path-facts">Nothing is selected</p>
      )}
      {children}
    </div>
  );
}

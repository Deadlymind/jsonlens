"use client";
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import { t } from "@/i18n";
import type { JsonDocument } from "@/lib/document";
import { numberLabel } from "@/lib/words";
import { DocumentLink } from "./document-link";
import type { Manner } from "./setup";

export interface TextHandle {
  focusAt: (offset: number) => void;
  showSearch: () => void;
}

type Shown = { first: number; last: number; before: boolean; after: boolean };

/** The document as text. Very long ones are shown in parts. */
export default function DocumentEditor({ doc, manner, ref }: { doc: JsonDocument; manner: Manner; ref?: Ref<TextHandle> }) {
  const host = useRef<HTMLDivElement>(null);
  const link = useRef<DocumentLink | null>(null);
  const [part, setPart] = useState<Shown | null>(null);
  const start = useEffectEvent((parent: HTMLElement) => new DocumentLink(doc, parent, manner, setPart));

  useEffect(() => {
    if (!host.current) return;
    const own = start(host.current);
    link.current = own;
    return () => {
      link.current = null;
      own.close();
    };
  }, [doc]);

  useEffect(() => link.current?.setManner(manner), [manner]);

  useImperativeHandle(
    ref,
    () => ({
      focusAt: (offset) => link.current?.focusAt(offset),
      showSearch: () => link.current?.showSearch(),
    }),
    [],
  );

  return (
    <>
      {part ? (
        <div className="part-bar">
          <p>{t("Lines {first} to {last}", { first: numberLabel(part.first), last: numberLabel(part.last) })}</p>
          <button type="button" className="btn small" disabled={!part.before} onClick={() => link.current?.turnPage(-1)}>
            Earlier part
          </button>
          <button type="button" className="btn small" disabled={!part.after} onClick={() => link.current?.turnPage(1)}>
            Later part
          </button>
        </div>
      ) : null}
      <div ref={host} className="code-host" />
    </>
  );
}

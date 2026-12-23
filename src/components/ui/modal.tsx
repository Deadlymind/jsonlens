"use client";
import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A dialog of the browser: it keeps the focus, closes with Escape and gives the focus back. A press beside it closes it
 * too, unless `holds` says that somebody has written something in it.
 */
export function Modal({ title, onClose, children, className = "", commands = false, holds }: { title: string; onClose: () => void; children: ReactNode; className?: string; commands?: boolean; holds?: () => boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      // The browser would put the keyboard on the first button, which is Close.
      (element.querySelector<HTMLElement>("[data-focus]") ?? element.querySelector<HTMLElement>("form :is(input, textarea, button)"))?.focus();
    }
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`dialog ${className}`}
      aria-labelledby={id}
      data-commands={commands ? "" : undefined}
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      onPointerDown={(event) => {
        // Outside of the sheet is still the dialog itself.
        if (event.target === event.currentTarget && !holds?.()) event.currentTarget.close();
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" title="Close" onClick={() => dialog.current?.close()}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

"use client";
import { useRef } from "react";
import { t } from "@/i18n";
import { Modal } from "./modal";

/** Somewhere to paste to, for phones and for everybody who looks for a field. A paste is enough, no button needed. */
export function PasteDialog({ title, action, onText, onClose }: { title: string; action: string; onText: (text: string) => void; onClose: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const take = (text: string) => {
    onClose();
    onText(text);
  };
  return (
    <Modal title={title} onClose={onClose} holds={() => Boolean(field.current?.value.trim())}>
      <textarea
        ref={field}
        className="field paste-field data"
        translate="no"
        aria-label={title}
        rows={9}
        data-focus=""
        spellCheck={false}
        placeholder={t('{ "paste": "your JSON here" }')}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text/plain");
          // Into an empty field: this is the whole document.
          if (!text.trim() || field.current?.value) return;
          event.preventDefault();
          take(text);
        }}
      />
      <div className="dialog-end">
        <button type="button" className="btn main" onClick={() => take(field.current?.value ?? "")}>
          {action}
        </button>
      </div>
    </Modal>
  );
}

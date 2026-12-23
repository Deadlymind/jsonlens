"use client";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import { readKey, removeKey, toast, useClassicWork, useDraft, writeKey } from "@/kit";
import type { JsonDocument } from "@/lib/document";
import type { PathSegment } from "@/lib/json/paths";
import type { Hint } from "@/lib/json/session";
import { setPreferences } from "@/lib/preferences";
import { DRAFTS, classicDocument, clearOwnWork, knowClassic } from "@/lib/storage";
import { useDocument, usePreferences } from "@/lib/use-document";
import type { Checking, Comparison, Conversion } from "./work";

/** Longer documents are not kept: writing them after every change would slow everything down. */
export const MOST_KEPT = 30_000_000;

export interface KeptDocument {
  name: string;
  text: string;
  hint: Hint;
  windows: boolean;
  /** Where somebody was. */
  path: PathSegment[];
  /** Counts the changes. */
  version: number;
}

const pack = (doc: JsonDocument, name: string, version: number): KeptDocument => ({ name, version, text: doc.text, hint: doc.meta.hint, windows: doc.meta.windows, path: doc.snapshot().selection?.path ?? [] });

/** What the other tools hold. Null for as long as nobody has changed anything there. */
export interface Works {
  comparison: Comparison | null;
  setComparison: (next: Comparison | null) => void;
  conversion: Conversion | null;
  setConversion: (next: Conversion | null) => void;
  checking: Checking | null;
  setChecking: (next: Checking | null) => void;
}

export interface Drafts {
  savedAt: number | null;
  /** A change waits to be written. */
  pending: boolean;
  /** Why nothing is kept right now, or null. */
  not: "off" | "refused" | "large" | null;
  /** The open document is somebody's own, and not a sample. */
  own: boolean;
  /** The document that was open before this one. */
  earlier: KeptDocument | null;
  /** Put the open document aside, because another one is about to take its place. */
  putAside: () => void;
  forget: () => void;
  setRemember: (on: boolean) => void;
}

/** Everything in this browser that outlives the tab: the open document, the one before it, and what the other tools hold. */
export function useDrafts(doc: JsonDocument, works: Works, arrived: () => boolean): Drafts {
  const { comparison, setComparison, conversion, setConversion, checking, setChecking } = works;
  const { version, length, name, touched } = useDocument(doc);
  const { remember } = usePreferences();
  const [earlier, setEarlier] = useState<KeptDocument | null>(null);
  /** The open document came from this browser: it is somebody's work even while nothing was changed. */
  const [restored, setRestored] = useState(false);
  const own = touched || restored;
  /** Nothing of this browser has been opened yet. */
  const untold = useRef(true);

  const worth = remember && touched && length > 0 && length <= MOST_KEPT;
  const kept = useMemo(() => (worth ? pack(doc, name, version) : null), [worth, doc, name, version]);
  const draft = useDraft<KeptDocument>(DRAFTS.document, kept, (saved) => {
    if (!remember || !saved.text) return;
    // Called again when somebody asks for the version of another tab.
    const again = !untold.current;
    untold.current = false;
    if (!again && (arrived() || doc.snapshot().touched)) {
      // An address or another app brought another document. This one stays within reach, also when the new one is changed.
      setEarlier(saved);
      writeKey(DRAFTS.earlier, saved).catch(() => undefined);
      return;
    }
    setRestored(true);
    doc.load(saved.windows ? saved.text.replaceAll("\n", "\r\n") : saved.text, { name: saved.name, hint: saved.hint, label: saved.name, path: saved.path, fresh: !again });
  });

  const comparisonDraft = useDraft<Comparison>(DRAFTS.compare, remember && comparison && comparison.left.text.length + comparison.right.text.length <= MOST_KEPT ? comparison : null, setComparison);
  const conversionDraft = useDraft<Conversion>(DRAFTS.convert, remember && conversion && conversion.input.text.length <= MOST_KEPT ? conversion : null, setConversion);
  const checkingDraft = useDraft<Checking>(DRAFTS.schema, remember ? checking : null, setChecking);

  const { ready, savedAt, refused } = draft;
  // The document from before the last one.
  const start = useEffectEvent(() => {
    readKey<KeptDocument>(DRAFTS.earlier).then(
      (found) => {
        if (found?.text) setEarlier((now) => now ?? found);
      },
      () => undefined,
    );
  });
  useEffect(() => {
    if (ready) start();
  }, [ready]);

  const putAside = () => {
    if (!remember || !own || !length || length > MOST_KEPT) return;
    const aside = pack(doc, name, version);
    setEarlier(aside);
    writeKey(DRAFTS.earlier, aside).catch(() => undefined);
  };

  // The document that is open in the classic design. An address that brings another one wins.
  useClassicWork("document", {
    ready,
    empty: !own,
    read: () => {
      const text = remember && !arrived() ? classicDocument() : null;
      if (text === null || text !== doc.fileText()) return text;
      // The same text is open here, so there is nothing to offer.
      knowClassic(text);
      return null;
    },
    open: (text) => {
      const file = "document.json";
      putAside();
      doc.load(text, { name: file, label: t("Open {name}", { name: file }), fresh: !own });
      // From now on it is somebody's work here too, and this design keeps a copy of its own.
      doc.rename(file);
    },
  });

  const not = !remember ? "off" : refused ? "refused" : length > MOST_KEPT ? "large" : null;
  // What nobody keeps would be gone with the page. The button to the other design then opens a tab of its own.
  const open = not !== null && (own || comparison !== null || conversion !== null || checking !== null);
  useEffect(() => {
    window.loadoutOpenWork = open;
    return () => {
      window.loadoutOpenWork = false;
    };
  }, [open]);

  return {
    savedAt: own ? savedAt : null,
    pending: draft.pending,
    not,
    own,
    earlier,
    putAside,
    forget: () => {
      setRestored(false);
      setEarlier(null);
      void draft.forget();
      removeKey(DRAFTS.earlier).catch(() => undefined);
    },
    setRemember: (on) => {
      setPreferences({ remember: on });
      if (on) {
        toast.success(t("This browser keeps your work from now on."), { id: "remember" });
        return;
      }
      setEarlier(null);
      void Promise.all([draft, comparisonDraft, conversionDraft, checkingDraft].map(({ forget }) => forget()))
        .then(clearOwnWork)
        .then(
          () =>
            toast.success(classicDocument() === null ? t("Turned off. What was kept has been deleted from this browser.") : t("Turned off, and what was kept here has been deleted. The classic design has a switch of its own and still keeps a document."), {
              id: "remember",
              duration: classicDocument() === null ? undefined : 12_000,
            }),
          () => undefined,
        );
    },
  };
}

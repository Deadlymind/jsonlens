"use client";
import { Check, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { t } from "@/i18n";
import { useDocument, usePreferences } from "@/lib/use-document";
import { countLabel, numberLabel, pathLabel, sizeLabel, timeLabel } from "@/lib/words";
import { useLocale } from "@/use-locale";
import { useDesk } from "./desk";
import type { Drafts } from "./use-drafts";
import type { Named } from "./work";

const NOT = { off: "Not kept in this browser", refused: "This browser does not allow keeping it", large: "Too large to be kept (over 30 MB)" };

/** One of the texts that a tool works with, and how large it is. */
function TextFact({ name, text }: Named) {
  const bytes = useMemo(() => new Blob([text]).size, [text]);
  return text ? (
    <li>
      {name} {sizeLabel(bytes)}
    </li>
  ) : null;
}

/** Facts about the document at the very bottom, and whether it is kept. Some tools have texts of their own. */
export function StatusBar({ drafts, busy, texts }: { drafts: Drafts; busy: string | null; texts: readonly Named[] | null }) {
  const { doc, showText } = useDesk();
  const lang = useLocale();
  const { summary, reading, slow, version } = useDocument(doc);
  const { remember } = usePreferences();
  const { savedAt, pending, not } = drafts;
  const [again] = summary?.repeated ?? [];
  const broken = Boolean(summary?.faultCount);
  return (
    <footer className="status">
      <p className="status-state" role="status">
        {busy ? (
          busy
        ) : slow === "reading" ? (
          "Reading the document…"
        ) : slow ? (
          "Changing the document…"
        ) : texts ? null : !summary || summary.empty ? (
          "Waiting for a document"
        ) : (
          <>
            {broken ? <TriangleAlert size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
            <span>{broken ? "Invalid JSON" : summary.lines ? "Valid JSON Lines" : "Valid JSON"}</span>
          </>
        )}
      </p>
      {texts ? (
        <ul data-user-content="">
          {texts.map((one, k) => (
            <TextFact key={k} {...one} />
          ))}
        </ul>
      ) : summary && !summary.empty ? (
        <ul data-user-content="">
          <li>{sizeLabel(summary.size)}</li>
          {summary.bytes < summary.size * 0.97 ? <li>{t("{size} without spaces", { size: sizeLabel(summary.bytes) })}</li> : null}
          <li>{countLabel(summary.values, "{count} value", "{count} values")}</li>
          <li>{t("depth {depth}", { depth: numberLabel(summary.depth) })}</li>
          {/* The first document was read long ago, on another machine. */}
          {version > 1 && !reading ? <li>{summary.time < 1 ? t("read in less than 1 ms") : t("read in {time}", { time: timeLabel(summary.time) })}</li> : null}
        </ul>
      ) : null}
      {again && !texts ? (
        <button type="button" className="plain" title={t("Most programs only keep the last one.")} onClick={() => showText(again.offset)}>
          <span data-user-content="">{t("{name} is there more than once", { name: pathLabel(again.path) })}</span>
        </button>
      ) : null}
      <p className="status-kept" data-user-content="">
        {not ? t(NOT[not]) : pending ? t("Saving") : savedAt ? t("Saved at {time}", { time: new Date(savedAt).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }) }) : ""}
      </p>
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(event) => drafts.setRemember(event.target.checked)} />
        Remember my work
      </label>
    </footer>
  );
}

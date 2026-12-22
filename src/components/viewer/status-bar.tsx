"use client";
import { Check, TriangleAlert } from "lucide-react";
import { t } from "@/i18n";
import { useDocument, usePreferences } from "@/lib/use-document";
import { countLabel, numberLabel, pathLabel, sizeLabel, timeLabel } from "@/lib/words";
import { useLocale } from "@/use-locale";
import { useDesk } from "./desk";
import type { Drafts } from "./use-drafts";

const NOT = { off: "Not kept in this browser", refused: "This browser does not allow keeping it", large: "Too large to be kept (over 30 MB)" };

/** Facts about the document at the very bottom, and whether it is kept. */
export function StatusBar({ drafts, busy }: { drafts: Drafts; busy: string | null }) {
  const { doc, showText } = useDesk();
  const lang = useLocale();
  const { summary, reading, version } = useDocument(doc);
  const { remember } = usePreferences();
  const { savedAt, not } = drafts;
  const [again] = summary?.repeated ?? [];
  const broken = Boolean(summary?.faultCount);
  return (
    <footer className="status">
      <p className="status-state" role="status">
        {busy ? (
          busy
        ) : !summary || summary.empty ? (
          "Waiting for a document"
        ) : (
          <>
            {broken ? <TriangleAlert size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
            <span>{broken ? "Invalid JSON" : summary.lines ? "Valid JSON Lines" : "Valid JSON"}</span>
          </>
        )}
      </p>
      {summary && !summary.empty ? (
        <ul data-user-content="">
          <li>{sizeLabel(summary.size)}</li>
          <li>{countLabel(summary.values, "{count} value", "{count} values")}</li>
          <li>{t("depth {depth}", { depth: numberLabel(summary.depth) })}</li>
          {/* The first document was read long ago, on another machine. */}
          {version > 1 && !reading ? <li>{t("read in {time}", { time: timeLabel(summary.time) })}</li> : null}
        </ul>
      ) : null}
      {again ? (
        <button type="button" className="plain" title={t("Most programs only keep the last one.")} onClick={() => showText(again.offset)}>
          <span data-user-content="">{t("{name} is there twice", { name: pathLabel(again.path) })}</span>
        </button>
      ) : null}
      <p className="status-kept" data-user-content="">
        {not ? t(NOT[not]) : savedAt ? t("Saved at {time}", { time: new Date(savedAt).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }) }) : ""}
      </p>
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(event) => drafts.setRemember(event.target.checked)} />
        Remember my work
      </label>
    </footer>
  );
}

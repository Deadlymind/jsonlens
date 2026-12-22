"use client";
import { TriangleAlert, X } from "lucide-react";
import { useMemo } from "react";
import { t } from "@/i18n";
import { NOTATIONS, guessNotation } from "@/lib/files";
import type { Fix } from "@/lib/json/mend";
import { useDocument } from "@/lib/use-document";
import { countLabel, listLabel, placeLabel, say, shareLabel } from "@/lib/words";
import { readAs } from "./actions";
import { useDesk } from "./desk";

/** Where the text is broken, what is wrong there, and the way out. */
export function FaultBar({ onMend }: { onMend: () => void }) {
  const { doc, showText } = useDesk();
  const { summary } = useDocument(doc);
  const { text } = doc;
  const looksLike = useMemo(() => guessNotation(text), [text]);
  const [fault] = summary?.faults ?? [];
  if (!summary || !fault) return null;
  return (
    <div className="fault-bar" role="status">
      <TriangleAlert size={20} aria-hidden="true" />
      <p>
        <button type="button" className="plain" onClick={() => showText(fault.offset)}>
          {placeLabel(fault.line, fault.column)}
        </button>
        <span>{say(fault.message)}</span>
        {summary.faultCount > 1 ? <span className="fault-more">{countLabel(summary.faultCount - 1, "{count} more fault", "{count} more faults")}</span> : null}
        {looksLike !== "json" ? <span className="fault-more">{t("This looks like {format}.", { format: NOTATIONS[looksLike] })}</span> : summary.read < summary.length && !summary.lines ? <span className="fault-more">{t("{share} of the text could be read.", { share: shareLabel(summary.read / summary.length) })}</span> : null}
      </p>
      {looksLike !== "json" ? (
        <button type="button" className="btn small" onClick={() => void readAs(doc, looksLike)}>
          {t("Read it as {format}", { format: NOTATIONS[looksLike] })}
        </button>
      ) : null}
      <button type="button" className="btn small" onClick={onMend}>
        Mend it
      </button>
    </div>
  );
}

/** What was mended and where, with the way back. */
export function Mended({ fixes, className, onUndo, onClose }: { fixes: Fix[]; className: string; onUndo: () => void; onClose: () => void }) {
  const places = fixes.reduce((sum, fix) => sum + fix.places.length, 0);
  return (
    <div className={className} role="status">
      <div className="note-head">
        <h2>{countLabel(places, "Mended in {count} place", "Mended in {count} places")}</h2>
        <button type="button" className="icon-btn" aria-label="Close" title="Close" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <ul>
        {fixes.map((fix) => (
          <li key={fix.what}>
            <span>{say(fix.what)}</span> <small>{listLabel(fix.places.slice(0, 4).map((place) => placeLabel(place.line)))}</small>
          </li>
        ))}
      </ul>
      <button type="button" className="btn small" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

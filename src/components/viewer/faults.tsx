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
        <span>{say(fault.said)}</span>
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

/** So many places of one kind are shown with what was there and what is there now. */
const SHOWN = 6;

/** What was mended and where, with the way back. Where it was a guess, both the old and the new words are shown. */
export function Mended({ fixes, className, onUndo, onClose, onShow }: { fixes: Fix[]; className: string; onUndo: () => void; onClose: () => void; onShow?: (offset: number) => void }) {
  // One place can have been mended in two ways at once.
  const listed = new Set(fixes.flatMap(({ places }) => places.map(({ from }) => from))).size;
  const count = listed + fixes.reduce((sum, fix) => sum + fix.count - fix.places.length, 0);
  return (
    <div className={className} role="status">
      <div className="note-head">
        <h2>{countLabel(count, "Mended in {count} place", "Mended in {count} places")}</h2>
        <button type="button" className="icon-btn" aria-label="Close" title="Close" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <ul data-user-content="">
        {fixes.map(({ what, guess, count: all, places }) => (
          <li key={what} className={guess ? "guess" : undefined}>
            <span>{t(what)}</span>{" "}
            {guess ? (
              <ul className="mended-places">
                {places.slice(0, SHOWN).map((place) => (
                  <li key={place.from}>
                    {onShow ? (
                      <button type="button" className="plain" onClick={() => onShow(place.from)}>
                        {placeLabel(place.line)}
                      </button>
                    ) : (
                      <small>{placeLabel(place.line)}</small>
                    )}{" "}
                    <span className="data" translate="no" dir="ltr">
                      {place.was ? <del>{place.was}</del> : null} {place.now ? <ins>{place.now}</ins> : null}
                    </span>
                  </li>
                ))}
                {all > SHOWN ? <li>{countLabel(all - SHOWN, "and {count} more place", "and {count} more places")}</li> : null}
              </ul>
            ) : (
              <small>{listLabel(places.slice(0, 4).map((place) => placeLabel(place.line)))}{all > 4 ? "…" : ""}</small>
            )}
          </li>
        ))}
      </ul>
      {fixes.some(({ guess }) => guess) ? <p>Some of this was a guess. Look at the places above, or undo it.</p> : null}
      <button type="button" className="btn small" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

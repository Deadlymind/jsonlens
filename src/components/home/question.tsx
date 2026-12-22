"use client";
import { Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { MapSheet } from "@/components/map/map-sheet";
import { useSize } from "@/components/map/use-glide";
import { t } from "@/i18n";
import { toPointer } from "@/lib/json/paths";
import { Session } from "@/lib/json/session";
import { ferry } from "@/lib/samples";
import { countLabel, pathLabel, say } from "@/lib/words";
import { useLocale } from "@/use-locale";

const QUESTIONS = [
  { label: "Lost things that nobody collected", path: "$.lostProperty[?(@.collected == false)].item" },
  { label: "Boats with more than 50 seats", path: "$.boats[?(@.seats > 50)].name" },
  { label: "Crossings shorter than 20 minutes", path: "$.sailings[?(@.minutes < 20)]" },
  { label: "Every depth above 40 metres", path: "$.depths[*][?(@ > 40)]" },
];
const SHOWN = 6;
/** The size of the first map, until the real one is known. */
const FIRST = { width: 860, height: 500 };

/** A question in JSONPath, answered on the map: what fits stays lit. */
export function Question() {
  useLocale();
  const [session] = useState(() => {
    const own = new Session();
    own.open({ text: ferry(), hint: "json", version: 1 });
    return own;
  });
  const [typed, setTyped] = useState(QUESTIONS[0].path);
  const area = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(area) ?? FIRST;
  const { found, layout, items } = useMemo(() => {
    const wanted = typed.trim();
    const result = session.find({ typed: wanted });
    return { found: result, layout: session.map({ place: null, width, height }), items: session.foundItems({ from: 0, to: SHOWN }) };
  }, [session, typed, width, height]);
  const { error, total } = found;

  return (
    <section className="question" aria-labelledby="question-title">
      <div className="question-words">
        <h2 id="question-title">Ask, and the map answers</h2>
        <p>Search for a word, or write a JSONPath. Whatever fits stays lit, and you see at once where in the document it lives.</p>
        <label className="question-field">
          <span className="sr">Search or JSONPath</span>
          <Search size={18} aria-hidden="true" />
          <input className="data" translate="no" value={typed} spellCheck={false} autoComplete="off" autoCapitalize="off" onChange={(event) => setTyped(event.target.value)} aria-describedby="question-result" />
        </label>
        <ul className="question-list">
          {QUESTIONS.map(({ label, path }) => (
            <li key={path}>
              <button type="button" className="plain" aria-pressed={typed === path} onClick={() => setTyped(path)}>
                {label}
              </button>
            </li>
          ))}
        </ul>
        <div id="question-result" aria-live="polite">
          <h3>{error ? say(error.message) : !typed.trim() ? t("Nothing is asked yet") : countLabel(total, "{count} match", "{count} matches")}</h3>
          <ol className="question-items" data-user-content="">
            {items.map(({ node, path, preview }) => (
              <li key={node}>
                <Link href={`/viewer/?sample=ferry&at=${encodeURIComponent(toPointer(path))}`} prefetch={false}>
                  <b>{pathLabel(path)}</b> <span>{preview}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="question-map" ref={area}>
        <div className="flip">
          <MapSheet layout={layout} hits={layout.hits ?? layout.blocks.map(() => 0)} />
        </div>
      </div>
    </section>
  );
}

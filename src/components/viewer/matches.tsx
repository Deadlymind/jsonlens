"use client";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { blockTone } from "@/components/map/layers";
import { useMedia } from "@/components/ui/use-media";
import { useVirtual } from "@/components/ui/use-virtual";
import { t } from "@/i18n";
import { copy, save } from "@/kit";
import { attempt } from "@/lib/attempt";
import type { Finding } from "@/lib/document";
import { toJsonPath } from "@/lib/json/paths";
import { ARRAY } from "@/lib/json/scan";
import { useDocument } from "@/lib/use-document";
import { numberLabel, pathLabel, timeLabel } from "@/lib/words";
import { stampOf, useAnswer, useDesk } from "./desk";

/** Everything that was found, one below the other, to walk through or to take along. */
export function Matches({ finding }: { finding: Finding }) {
  const { doc } = useDesk();
  const state = useDocument(doc);
  const { result } = finding;
  const [as, setAs] = useState<"values" | "paths">("values");
  const coarse = useMedia("(pointer: coarse)");
  const height = as === "paths" ? (coarse ? 44 : 30) : 50;
  const count = result?.computed ? 0 : (result?.count ?? 0);
  const { attach, from, to, show } = useVirtual(count, height);
  const input = useMemo(() => [{ from, to }] as [{ from: number; to: number }], [from, to]);
  const items = useAnswer(doc.engine, stampOf(state), "foundItems", input) ?? [];
  const at = useRef(-1);

  const text = () => (result?.computed ? Promise.resolve(JSON.stringify(result.computed.length === 1 ? result.computed[0] : result.computed)) : doc.engine.ask("foundText", { as }));
  const take = () => attempt(async () => copy(await text(), t("Result copied")));
  const download = () =>
    attempt(async () => {
      const content = await text();
      save(new Blob([content], { type: as === "values" ? "application/json" : "text/plain" }), as === "values" ? "query-result.json" : "query-paths.txt");
    });

  const keys = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(count - 1, at.current + step));
    at.current = next;
    show(next);
    const item = items[next - from];
    if (item) void doc.goTo(item.node, "find");
  };

  if (!result) return null;
  return (
    <div className="matches">
      <div className="matches-head">
        <div className="choice" role="group" aria-label="What to list">
          <button type="button" aria-pressed={as === "values"} onClick={() => setAs("values")}>
            Values
          </button>
          <button type="button" aria-pressed={as === "paths"} onClick={() => setAs("paths")}>
            Paths
          </button>
        </div>
        <button type="button" className="btn small" disabled={!count && !result.computed} onClick={() => void take()}>
          Copy
        </button>
        <button type="button" className="btn small" disabled={!count && !result.computed} onClick={() => void download()}>
          Download
        </button>
        <span className="matches-time" data-user-content="">
          {timeLabel(result.time)}
        </span>
      </div>
      {result.computed ? (
        <p className="matches-computed data t-number">{result.computed.map((one) => numberLabel(one)).join(", ")}</p>
      ) : (
        <div ref={attach} className="rows" role="listbox" tabIndex={0} dir="ltr" aria-label="Matches" data-user-content="" translate="no" onKeyDown={keys}>
          <div role="presentation" style={{ height: count * height }}>
            {items.map((item, k) => (
              <div
                key={item.node}
                role="option"
                aria-selected={state.selection?.node === item.node}
                className={as === "paths" ? "match" : "match two"}
                style={{ top: (from + k) * height, height }}
                onClick={() => {
                  at.current = from + k;
                  void doc.goTo(item.node, "find");
                }}
              >
                <i className={item.kind <= ARRAY ? "row-kind holds" : `row-kind b-${blockTone(item.kind)}`} aria-hidden="true" />
                {as === "paths" ? (
                  <b>{toJsonPath(item.path)}</b>
                ) : (
                  <>
                    <b>{pathLabel(item.path)}</b>
                    <span>{item.preview}</span>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {!count && !result.computed ? <p className="pane-empty">No matches</p> : null}
    </div>
  );
}

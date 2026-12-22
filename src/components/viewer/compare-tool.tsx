"use client";
import { ArrowDown, ArrowLeftRight, ArrowUp, ChevronsUpDown, Copy, Ellipsis, Eraser, FileInput, FilePen, FileText, FolderOpen, GitCompareArrows } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useRef, useState } from "react";
import type { FieldHandle } from "@/components/editor/code-field";
import { CodeLines } from "@/components/ui/code-lines";
import { Menu, MenuItem } from "@/components/ui/menu";
import { useMedia } from "@/components/ui/use-media";
import { useLate } from "@/components/ui/use-late";
import { useVirtual } from "@/components/ui/use-virtual";
import { t } from "@/i18n";
import { copy } from "@/kit";
import { attempt } from "@/lib/attempt";
import type { DiffRow } from "@/lib/json/diff";
import { paint } from "@/lib/json/paint";
import { countLabel, numberLabel, pathLabel, placeLabel, say, sayTrouble } from "@/lib/words";
import { useAnswer } from "./desk";
import type { Compared, Outcome } from "./use-comparison";
import type { Opening } from "./use-opening";
import { Views } from "./views";
import type { Comparison, Named } from "./work";

const CodeField = dynamic(() => import("@/components/editor/code-field"), { ssr: false, loading: () => <div className="code-host" /> });

type Part = "left" | "right" | "result";
const PARTS = [
  { id: "left", name: "Original", Icon: FileText },
  { id: "right", name: "Changed", Icon: FilePen },
  { id: "result", name: "Differences", Icon: GitCompareArrows },
] as const;

const WORDS = { added: "Added", removed: "Removed", changed: "Changed value", same: "" } as const;
const SIGNS = { added: "+", removed: "−", changed: "~", same: "" } as const;

/** One side of a line: its number is left out on purpose, because both texts are laid out afresh for comparing. */
function Half({ row, side }: { row: DiffRow; side: "left" | "right" }) {
  const text = row[side];
  const { kind } = row;
  const touched = kind !== "same" && text !== null;
  return (
    <div role="cell" className={text === null ? "half void" : touched ? `half ${kind === "changed" ? (side === "left" ? "removed" : "added") : kind}` : "half"}>
      {touched ? (
        <>
          <i aria-hidden="true">{SIGNS[kind]}</i>
          <span className="sr">{t(WORDS[kind])}: </span>
        </>
      ) : null}
      {text === null ? null : (
        <span className="half-text" style={{ paddingInlineStart: `${row.depth * 2}ch` }}>
          <CodeLines lines={[{ indent: 0, tokens: paint(text) }]} />
          {row.fold ? <em>{row.fold.list ? countLabel(row.fold.count, "{count} item", "{count} items") : countLabel(row.fold.count, "{count} key", "{count} keys")}</em> : null}
        </span>
      )}
    </div>
  );
}

/** Where the differences lie in the whole result: one mark for each, in the strip beside it. */
function Strip({ outcome, narrow, total, onGo }: { outcome: Outcome; narrow: boolean; total: number; onGo: (change: number) => void }) {
  // Neighbours that would fall onto the same pixel are one mark.
  const marks = useMemo(() => {
    const out: { at: number; kind: string; change: number }[] = [];
    outcome.changes.forEach(({ kind, row, line }, change) => {
      const at = Math.round(((narrow ? line : row) / Math.max(1, total)) * 400) / 4;
      const last = out.at(-1);
      if (!last || last.at !== at || last.kind !== kind) out.push({ at, kind, change });
    });
    return out;
  }, [outcome, narrow, total]);
  return (
    <div className="strip" aria-hidden="true">
      {marks.map(({ at, kind, change }) => (
        <button key={change} type="button" tabIndex={-1} className={kind} style={{ top: `${at}%` }} onClick={() => onGo(change)} />
      ))}
    </div>
  );
}

interface SideProps {
  title: string;
  side: "left" | "right";
  value: Named;
  error: Outcome["errors"][number];
  onChange: (value: Named) => void;
  onSwap: () => void;
  opening: Opening;
}

function Side({ title, side, value, error, onChange, onSwap, opening }: SideProps) {
  const field = useRef<FieldHandle>(null);
  return (
    <section className="pane" data-part={side} aria-label={title}>
      <div className="pane-head">
        <h2>{title}</h2>
        <span className="pane-file data" data-user-content="">
          {value.name}
        </span>
        <Menu label={side === "left" ? "More for the original" : "More for the changed document"} className="icon-btn" button={<Ellipsis size={20} aria-hidden="true" />} end>
          <MenuItem icon={<FolderOpen size={18} aria-hidden="true" />} onSelect={() => opening.pick(side)}>
            Open a file
          </MenuItem>
          <MenuItem icon={<FileInput size={18} aria-hidden="true" />} onSelect={() => opening.bring(side)}>
            Use the open document
          </MenuItem>
          <MenuItem icon={<ArrowLeftRight size={18} aria-hidden="true" />} onSelect={onSwap}>
            Swap
          </MenuItem>
          <MenuItem icon={<Eraser size={18} aria-hidden="true" />} onSelect={() => onChange({ name: "", text: "" })}>
            Clear
          </MenuItem>
        </Menu>
      </div>
      <CodeField ref={field} label={side === "left" ? t("Original JSON") : t("Changed JSON")} hint={side === "left" ? t("Paste the original JSON") : t("Paste the changed JSON")} notation="json" value={value.text} fault={error?.offset ?? null} onChange={(text) => onChange({ ...value, text })} />
      {error ? (
        <p className="field-fault" role="status">
          <button type="button" className="plain" onClick={() => field.current?.show(error.offset)}>
            {placeLabel(error.line, error.column)}
          </button>{" "}
          <span>{say(error.message)}</span>
        </p>
      ) : null}
    </section>
  );
}

function Patch({ compared }: { compared: Compared }) {
  const { engine, outcome } = compared;
  const load = useMemo(() => () => (outcome ? engine.ask("patch") : Promise.resolve("")), [engine, outcome]);
  const text = useLate(load);
  return text === null ? <p className="pane-empty">Working…</p> : <CodeField label={t("JSON Patch")} notation="json" value={text} readOnly />;
}

/** Two documents, value by value. What stayed the same is folded away, what changed stands side by side. */
export function CompareTool({ comparison, compared, onChange, opening }: { comparison: Comparison; compared: Compared; onChange: (next: Comparison) => void; opening: Opening }) {
  const { left, right, full, byPosition, away } = comparison;
  const { engine, outcome, trouble, busy } = compared;
  const narrow = useMedia("(max-width: 759px)");
  const coarse = useMedia("(pointer: coarse)");
  const height = coarse ? 28 : 23;
  const [face, setFace] = useState<"lines" | "patch">("lines");
  const [now, setNow] = useState<{ of: Outcome | null; change: number }>({ of: null, change: -1 });
  const at = now.of === outcome ? now.change : -1;
  /** The part that a phone shows. Whoever has two documents wants to see the result first. */
  const [part, setPart] = useState<Part>(right.text.trim() ? "result" : "right");

  const good = outcome && !outcome.errors[0] && !outcome.errors[1] ? outcome : null;
  const count = good ? (narrow ? good.lines : good.total) : 0;
  const { attach, from, to, show } = useVirtual(count, height);
  const input = useMemo((): [{ from: number; to: number }] => [{ from, to }], [from, to]);
  const rows = useAnswer(engine, good, narrow ? "compareLines" : "compareRows", input) ?? [];
  const same = good !== null && good.added + good.removed + good.changed === 0;

  const go = (change: number) => {
    if (!good?.changes.length) return;
    const next = (change + good.changes.length) % good.changes.length;
    setNow({ of: outcome, change: next });
    show(narrow ? good.changes[next].line : good.changes[next].row, "center");
  };
  const current = good && at >= 0 ? good.changes[at] : null;
  const swap = () => onChange({ ...comparison, left: right, right: left });

  return (
    <div className={away ? "panes compare away" : "panes compare"} data-part={part}>
      <div className="band compare-band">
        <p className="compare-counts" role="status">
          {good && !same ? (
            <>
              <span className="count added">{countLabel(good.added, "{count} added", "{count} added")}</span>
              <span className="count removed">{countLabel(good.removed, "{count} removed", "{count} removed")}</span>
              <span className="count changed">{countLabel(good.changed, "{count} changed", "{count} changed")}</span>
            </>
          ) : (
            <span>{busy ? "Comparing…" : same ? "No differences" : "Waiting for two documents"}</span>
          )}
        </p>
        <div className="band-end">
          <label className="check">
            <input type="checkbox" checked={full} onChange={(event) => onChange({ ...comparison, full: event.target.checked })} />
            Unchanged in full
          </label>
          <label className="check">
            <input type="checkbox" checked={byPosition} onChange={(event) => onChange({ ...comparison, byPosition: event.target.checked })} />
            Lists by position
          </label>
        </div>
      </div>

      <div className="compare-sides">
        <Side title="Original" side="left" value={left} error={outcome?.errors[0] ?? null} opening={opening} onSwap={swap} onChange={(next) => onChange({ ...comparison, left: next })} />
        <button type="button" className="icon-btn compare-swap" aria-label="Swap" title="Swap" onClick={swap}>
          <ArrowLeftRight size={18} aria-hidden="true" />
        </button>
        <Side title="Changed" side="right" value={right} error={outcome?.errors[1] ?? null} opening={opening} onSwap={swap} onChange={(next) => onChange({ ...comparison, right: next })} />
      </div>

      <section className="pane compare-result" data-part="result" aria-label="Differences">
        <div className="pane-head">
          <span className="faces" role="group" aria-label="Show the differences as">
            <button type="button" aria-pressed={face === "lines"} onClick={() => setFace("lines")}>
              Differences
            </button>
            <button type="button" aria-pressed={face === "patch"} disabled={!good} onClick={() => setFace("patch")}>
              JSON Patch
            </button>
          </span>
          {face === "lines" ? (
            <div className="compare-steps">
              <p aria-live="polite" data-user-content="">
                {current && good ? (
                  <>
                    <b className="data">{pathLabel(current.path)}</b> <span>{t("{at} of {count}", { at: numberLabel(at + 1), count: numberLabel(good.changes.length) })}</span>
                  </>
                ) : null}
              </p>
              <button type="button" className="icon-btn" aria-label="Previous difference" title="Previous difference" disabled={!good?.changes.length} onClick={() => go(at < 0 ? -1 : at - 1)}>
                <ArrowUp size={18} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label="Next difference" title="Next difference" disabled={!good?.changes.length} onClick={() => go(at + 1)}>
                <ArrowDown size={18} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {face === "patch" && good ? (
            <button type="button" className="icon-btn" aria-label="Copy as JSON Patch" title="Copy as JSON Patch" onClick={() => void attempt(async () => copy(await engine.ask("patch"), t("JSON Patch copied")))}>
              <Copy size={17} aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" className="btn small" aria-expanded={!away} onClick={() => onChange({ ...comparison, away: !away })}>
            <ChevronsUpDown size={16} aria-hidden="true" />
            {away ? "Show inputs" : "Hide inputs"}
          </button>
        </div>
        {face === "patch" && good ? (
          <Patch compared={compared} />
        ) : (
          <div className="compare-stage">
            <div ref={attach} className="rows" role="table" tabIndex={0} aria-label={t("Differences")} aria-rowcount={count} data-user-content="" translate="no">
              <div role="rowgroup" style={{ height: count * height }}>
                {rows.map((row, k) => (
                  <div key={from + k} role="row" aria-rowindex={from + k + 1} className={row.change >= 0 && row.change === at ? "line now" : "line"} style={{ top: (from + k) * height, height }}>
                    {narrow ? <Half row={row} side={row.right === null ? "left" : "right"} /> : <><Half row={row} side="left" /><Half row={row} side="right" /></>}
                  </div>
                ))}
              </div>
            </div>
            {good && good.changes.length ? <Strip outcome={good} narrow={narrow} total={count} onGo={go} /> : null}
            {trouble ? <p className="pane-empty">{sayTrouble(trouble)}</p> : same ? <p className="pane-empty over">The documents are identical (ignoring key order and whitespace)</p> : !outcome && !busy ? <p className="pane-empty">Paste, open or drop two documents. Their differences appear here.</p> : outcome && !good ? <p className="pane-empty">Mend the marked side first: only valid JSON can be compared.</p> : null}
          </div>
        )}
        {good?.truncated ? <p className="table-facts">Display shortened: too many rows to list</p> : null}
      </section>
      <Views list={PARTS} shown={part} onShow={setPart} />
    </div>
  );
}

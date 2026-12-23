"use client";
import { ArrowDown, ArrowLeftRight, ArrowUp, ChevronsUpDown, Copy, Ellipsis, Eraser, FileInput, FilePen, FileText, FolderOpen, GitCompareArrows } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { FieldHandle } from "@/components/editor/code-field";
import { useSize } from "@/components/map/use-glide";
import { Menu, MenuItem } from "@/components/ui/menu";
import { useMedia } from "@/components/ui/use-media";
import { useLate } from "@/components/ui/use-late";
import { useVirtual } from "@/components/ui/use-virtual";
import { t } from "@/i18n";
import { useCommands } from "@/kit";
import type { DiffRow } from "@/lib/json/diff";
import { countLabel, numberLabel, pathLabel, placeLabel, say, sayTrouble } from "@/lib/words";
import { Half, Strip, WholeRow } from "./compare-rows";
import { useAnswer } from "./desk";
import { copyPatch } from "./export-menu";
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
          <span>{say(error.said)}</span>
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

/** The row somebody went to: one that belongs to a difference, or one that is folded away. */
interface Chosen {
  of: Outcome;
  /** Position in the list of differences, -1 for something that did not change. */
  change: number;
  kind: DiffRow["kind"];
  left: number;
  right: number;
  depth: number;
  index: number;
  /** The view of it in full was closed. */
  closed?: boolean;
}

/** Two documents, value by value. What stayed the same is folded away, what changed stands side by side. */
export function CompareTool({ comparison, compared, onChange, opening }: { comparison: Comparison; compared: Compared; onChange: (next: Comparison) => void; opening: Opening }) {
  const { left, right, full, byPosition, away } = comparison;
  const { engine, outcome, trouble, busy } = compared;
  const narrow = useMedia("(max-width: 759px)");
  const coarse = useMedia("(pointer: coarse)");
  const height = coarse ? 28 : 23;
  const [face, setFace] = useState<"lines" | "patch">("lines");
  const [chosen, setChosen] = useState<Chosen | null>(null);
  /** The part that a phone shows. Whoever has two documents wants to see the result first. */
  const [part, setPart] = useState<Part>(right.text.trim() ? "result" : "right");

  const good = outcome && !outcome.errors[0] && !outcome.errors[1] ? outcome : null;
  const count = good ? (narrow ? good.lines : good.total) : 0;
  const { attach, from, to, show } = useVirtual(count, height);
  const input = useMemo((): [{ from: number; to: number }] => [{ from, to }], [from, to]);
  const rows = useAnswer(engine, good, narrow ? "compareLines" : "compareRows", input) ?? [];
  const same = good !== null && good.added + good.removed + good.changed === 0;

  // ---- one row at a time ----
  const here = chosen && chosen.of === good ? chosen : null;
  const at = here?.change ?? -1;
  const current = good && at >= 0 ? good.changes[at] : null;
  const some = Boolean(good?.changes.length);
  const go = (change: number) => {
    if (!good?.changes.length) return;
    const next = (change + good.changes.length) % good.changes.length;
    const { kind, left, right, path, row, line } = good.changes[next];
    const index = narrow ? line : row;
    setChosen({ of: good, change: next, kind, left, right, depth: path.length, index });
    show(index, "center");
  };

  // What is too long for its row, or folded away, stands below in full.
  const pane = useRef<HTMLElement>(null);
  const size = useSize(pane);
  /** Letters that fit into one side of a row. */
  const room = Math.floor((((size?.width ?? 1100) - 16) / (narrow ? 1 : 2) - 42) / (narrow ? 8.7 : 8.1));
  const wholeInput = useMemo((): [{ left: number; right: number }] | null => (here ? [{ left: here.left, right: here.right }] : null), [here]);
  const whole = useAnswer(engine, good, "compareWhole", wholeInput);
  const open = here !== null && !here.closed && whole !== null && (here.change < 0 || whole.longest + 2 * here.depth > room);
  const choose = (row: DiffRow, index: number) => {
    // Somebody marked words to copy them.
    if (!good || getSelection()?.isCollapsed === false) return;
    const { change, leftNode: left, rightNode: right, depth, fold } = row;
    if (change < 0 && !fold && (row.left ?? "").length + 2 * depth <= room) return;
    const again = open && here.left === left && here.right === right;
    setChosen({ of: good, change, kind: change < 0 ? "same" : good.changes[change].kind, left, right, depth, index, closed: again });
  };
  // The rows get smaller for it. The chosen one stays in sight.
  const stay = useEffectEvent(() => {
    if (here) show(here.index);
  });
  useEffect(() => {
    if (open) stay();
  }, [open, here]);

  useCommands([
    { id: "next-difference", title: t("Next difference"), group: t("Go to"), keys: "n", when: some, run: () => go(at + 1) },
    { id: "previous-difference", title: t("Previous difference"), group: t("Go to"), keys: "p", when: some, run: () => go(at < 0 ? -1 : at - 1) },
  ]);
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

      <section ref={pane} className="pane compare-result" data-part="result" aria-label="Differences">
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
              <button type="button" className="icon-btn" aria-label="Previous difference" title="Previous difference" disabled={!some} onClick={() => go(at < 0 ? -1 : at - 1)}>
                <ArrowUp size={18} aria-hidden="true" />
              </button>
              <button type="button" className="icon-btn" aria-label="Next difference" title="Next difference" disabled={!some} onClick={() => go(at + 1)}>
                <ArrowDown size={18} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {face === "patch" && good ? (
            <button type="button" className="icon-btn" aria-label="Copy as JSON Patch" title="Copy as JSON Patch" onClick={() => void copyPatch(compared)}>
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
                {rows.map((row, k) => {
                  const now = here !== null && (row.change >= 0 ? row.change === at : at < 0 && row.leftNode === here.left && row.rightNode === here.right);
                  return (
                    <div key={from + k} role="row" aria-rowindex={from + k + 1} className={now ? "line now" : "line"} style={{ top: (from + k) * height, height }} onClick={() => choose(row, from + k)}>
                      {narrow ? null : <Half row={row} side="left" room={room} />}
                      <Half row={row} side={narrow && row.right === null ? "left" : "right"} room={room} />
                    </div>
                  );
                })}
              </div>
            </div>
            {good && some ? <Strip outcome={good} narrow={narrow} total={count} onGo={go} /> : null}
            {trouble ? <p className="pane-empty">{sayTrouble(trouble)}</p> : same ? <p className="pane-empty over">{good.exact ? "Both texts are the same, letter for letter." : "Both documents hold the same values. Only spacing, the order of keys or the way something is written differs, such as 1.0 and 1."}</p> : !outcome && !busy ? <p className="pane-empty">Paste, open or drop two documents. Their differences appear here.</p> : outcome && !good ? <p className="pane-empty">Mend the marked side first: only valid JSON can be compared.</p> : null}
          </div>
        )}
        {face === "lines" && open ? <WholeRow whole={whole} kind={here.kind} onClose={() => setChosen({ ...here, closed: true })} /> : null}
        {good?.truncated ? <p className="table-facts">Display shortened: too many rows to list</p> : null}
        {good?.doubled !== null && good ? (
          <p className="table-facts" data-user-content="">
            {t("“{name}” is there more than once in the same object. Only its last value was compared.", { name: good.doubled })}
          </p>
        ) : null}
      </section>
      <Views list={PARTS} shown={part} onShow={setPart} />
    </div>
  );
}

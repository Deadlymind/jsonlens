"use client";
import { X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef } from "react";
import { t } from "@/i18n";
import { cutTokens, intoSight } from "@/lib/json/apart";
import type { DiffRow } from "@/lib/json/diff";
import { paint } from "@/lib/json/paint";
import type { Whole } from "@/lib/json/session";
import type { Excerpt, Token } from "@/lib/json/write";
import { countLabel } from "@/lib/words";
import type { Outcome } from "./use-comparison";

const WORDS = { added: "Added", removed: "Removed", changed: "Changed value", same: "" } as const;
const SIGNS = { added: "+", removed: "−", changed: "~", same: "" } as const;

type Side = "left" | "right";
type Kind = DiffRow["kind"];

const toneOf = (kind: Kind, side: Side) => (kind === "same" ? "half" : `half ${kind === "changed" ? (side === "left" ? "removed" : "added") : kind}`);

/** Data in its colours. The stretch from `from` to `to` is what the other side has not got. */
function Painted({ tokens, from = 0, to = 0 }: { tokens: readonly Token[]; from?: number; to?: number }) {
  const [before, inside, after] = cutTokens(tokens, from, to);
  const spans = (list: Token[]) =>
    list.map(({ text, tone }, k) => (
      <span key={k} className={`t-${tone}`}>
        {text}
      </span>
    ));
  return (
    <>
      {spans(before)}
      {inside.length ? <mark>{spans(inside)}</mark> : null}
      {spans(after)}
    </>
  );
}

function Sign({ kind }: { kind: Kind }) {
  return kind === "same" ? null : (
    <>
      <i aria-hidden="true">{SIGNS[kind]}</i>
      <span className="sr">{t(WORDS[kind])}: </span>
    </>
  );
}

/** One side of a line: its number is left out on purpose, because both texts are laid out afresh for comparing. */
export function Half({ row, side, room }: { row: DiffRow; side: Side; room: number }) {
  const { kind, depth, part, fold } = row;
  const text = row[side];
  if (text === null) return <div role="cell" className="half void" />;
  const { line, from, to } = part ? intoSight(text, part, side, room - 2 * depth) : { line: text, from: 0, to: 0 };
  return (
    <div role="cell" className={toneOf(kind, side)}>
      <Sign kind={kind} />
      <span style={{ paddingInlineStart: `${depth * 2}ch` }}>
        <Painted tokens={paint(line)} from={from} to={to} />
        {fold ? <em>{fold.list ? countLabel(fold.count, "{count} item", "{count} items") : countLabel(fold.count, "{count} key", "{count} keys")}</em> : null}
      </span>
    </div>
  );
}

/** Where the differences lie in the whole result: one mark for each, in the strip beside it. */
export function Strip({ outcome, narrow, total, onGo }: { outcome: Outcome; narrow: boolean; total: number; onGo: (change: number) => void }) {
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

function WholeSide({ shown, kind, side, from, to }: { shown: Excerpt | null; kind: Kind; side: Side; from?: number; to?: number }) {
  if (!shown) return <div className="half void" />;
  return (
    <div className={toneOf(kind, side)}>
      <Sign kind={kind} />
      {shown.lines.map(({ indent, tokens }, k) => (
        <div key={k} style={{ paddingInlineStart: `${indent}ch` }}>
          <Painted tokens={tokens} from={k ? 0 : from} to={k ? 0 : to} />
          {shown.cut && k === shown.lines.length - 1 ? " …" : null}
        </div>
      ))}
    </div>
  );
}

/** Both sides of the chosen row, from the first to the last letter. */
export function WholeRow({ whole, kind, onClose }: { whole: Whole; kind: Kind; onClose: () => void }) {
  const { left, right, part } = whole;
  const box = useRef<HTMLDivElement>(null);
  // In a long text the difference may be far down.
  useLayoutEffect(() => {
    const mark = box.current?.querySelector("mark");
    if (box.current && mark) box.current.scrollTop += mark.getBoundingClientRect().top - box.current.getBoundingClientRect().top - box.current.clientHeight / 3;
  }, [whole]);
  return (
    <div ref={box} className="whole" role="group" tabIndex={0} aria-label={t("The whole value")} data-user-content="" translate="no">
      <WholeSide shown={left} kind={kind} side="left" from={part?.from} to={part?.left} />
      <WholeSide shown={right} kind={kind} side="right" from={part?.from} to={part?.right} />
      <button type="button" className="icon-btn" aria-label={t("Close")} title={t("Close")} onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

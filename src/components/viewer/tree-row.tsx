"use client";
import { ChevronRight } from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { blockTone } from "@/components/map/layers";
import { t } from "@/i18n";
import { ARRAY, NULL, NUMBER, OBJECT, TEXT } from "@/lib/json/scan";
import type { TreeRow } from "@/lib/json/tree-rows";
import { holdsLabel, kindLabel, sizeLabel } from "@/lib/words";

const toneOf = (kind: number) => (kind === TEXT ? "t-text" : kind === NUMBER ? "t-number" : kind === NULL ? "t-null" : kind > NUMBER ? "t-bool" : "t-mark");

/** A small field in the row. Enter keeps what was typed, Escape forgets it. */
function Field({ label, value, onDone }: { label: string; value: string; onDone: (typed: string | null) => void }) {
  const [typed, setTyped] = useState(value);
  const keys = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") onDone(typed);
    else if (event.key === "Escape") onDone(null);
    else return;
    event.preventDefault();
  };
  return (
    <input
      className="row-field"
      aria-label={label}
      value={typed}
      autoFocus
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      style={{ width: `${Math.max(8, typed.length + 3)}ch` }}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTyped(event.target.value)}
      onKeyDown={keys}
      onBlur={() => onDone(typed)}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

export type Editing = "name" | "value";

interface RowProps {
  id: string;
  row: TreeRow;
  top: number;
  height: number;
  chosen: boolean;
  /** What the document itself is called. */
  whole: string;
  /** What is being typed in this row, and what it starts with. */
  editing: { what: Editing; start: string } | null;
  onChoose: () => void;
  onToggle: () => void;
  onOpenMenu: (event: MouseEvent) => void;
  onEdit: (what: Editing) => void;
  onEdited: (typed: string | null) => void;
}

export function Row({ id, row, top, height, chosen, whole, editing, onChoose, onToggle, onOpenMenu, onEdit, onEdited }: RowProps) {
  const { kind, name, title, item, order, open, count, depth } = row;
  const holds = kind <= ARRAY;
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={depth + 1}
      aria-posinset={order + 1}
      aria-setsize={row.siblings}
      aria-selected={chosen}
      aria-expanded={holds && count ? open : undefined}
      className={`row${row.found ? " found" : ""}`}
      style={{ top, height, paddingInlineStart: `calc(4px + ${Math.min(depth, 24)} * var(--step))` }}
      onClick={onChoose}
      onDoubleClick={() => (holds ? (count ? onToggle() : undefined) : onEdit("value"))}
      onContextMenu={(event) => {
        event.preventDefault();
        onChoose();
        onOpenMenu(event);
      }}
    >
      {holds && count ? (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className={open ? "row-toggle open" : "row-toggle"}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <ChevronRight size={16} />
        </button>
      ) : (
        <i className="row-toggle" />
      )}
      {holds ? <i className="row-holds">{kind === OBJECT ? "{}" : "[]"}</i> : <i className={`row-kind b-${blockTone(kind)}`} />}
      {editing?.what === "name" ? <Field label={t("Name")} value={editing.start} onDone={onEdited} /> : <b className={item ? "row-order" : undefined}>{depth === 0 && name === null && !item ? whole : (name ?? order)}</b>}
      {editing?.what === "value" ? (
        <Field label={t("Value")} value={editing.start} onDone={onEdited} />
      ) : holds ? (
        <>
          {title ? <span className="row-title">{title}</span> : null}
          <span className="row-count">{holdsLabel(kind, count)}</span>
          {open || !row.preview ? null : <span className="row-value row-short t-mark">{row.preview}</span>}
        </>
      ) : (
        <span className={`row-value ${toneOf(kind)}`}>
          {row.preview}
          <span className="sr">, {kindLabel(kind)}</span>
        </span>
      )}
      {holds ? <span className="row-size">{sizeLabel(row.bytes)}</span> : null}
    </div>
  );
}

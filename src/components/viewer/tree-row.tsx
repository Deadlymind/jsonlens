"use client";
import { ChevronRight } from "lucide-react";
import type { MouseEvent } from "react";
import { blockTone } from "@/components/map/layers";
import { t } from "@/i18n";
import { ARRAY, NULL, NUMBER, OBJECT, TEXT } from "@/lib/json/scan";
import type { TreeRow } from "@/lib/json/tree-rows";
import { holdsLabel, kindLabel, sizeLabel } from "@/lib/words";
import { InlineField } from "./inline-field";

const toneOf = (kind: number) => (kind === TEXT ? "t-text" : kind === NUMBER ? "t-number" : kind === NULL ? "t-null" : kind > NUMBER ? "t-bool" : "t-mark");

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
      {editing?.what === "name" ? <InlineField className="row-field" grows label={t("Name")} value={editing.start} onDone={onEdited} /> : <b className={item ? "row-order" : undefined}>{depth === 0 && name === null && !item ? whole : (name ?? order)}</b>}
      {editing?.what === "value" ? (
        <InlineField className="row-field" grows label={t("Value")} value={editing.start} onDone={onEdited} />
      ) : holds ? (
        <>
          {title ? <span className="row-title">{title}</span> : null}
          <span className="row-count">
            {/* The tree runs from left to right in every language, a number with its word does not. */}
            <bdi>{holdsLabel(kind, count)}</bdi>
          </span>
          {open || !row.preview ? null : <span className="row-value row-short t-mark">{row.preview}</span>}
        </>
      ) : (
        <span className={`row-value ${toneOf(kind)}`}>
          {row.preview}
          <span className="sr">, {kindLabel(kind)}</span>
        </span>
      )}
      {holds ? <span className="row-size"><bdi>{sizeLabel(row.bytes)}</bdi></span> : null}
    </div>
  );
}

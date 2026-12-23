"use client";
import { ChevronsDownUp, Plus } from "lucide-react";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Menu, MenuItem, type MenuHandle } from "@/components/ui/menu";
import { useMedia } from "@/components/ui/use-media";
import { useVirtual } from "@/components/ui/use-virtual";
import { t } from "@/i18n";
import { toast, useCommands } from "@/kit";
import type { Finding } from "@/lib/document";
import { ARRAY, OBJECT, TEXT } from "@/lib/json/scan";
import type { TreeRow } from "@/lib/json/tree-rows";
import { useDocument } from "@/lib/use-document";
import { countLabel, numberLabel, pathLabel, timeLabel } from "@/lib/words";
import { addValue, changeValue, copyValue, moveValue, removeValue, renameValue, typeOver } from "./actions";
import { stampOf, useAnswer, useDesk } from "./desk";
import { Matches } from "./matches";
import { Pane, type PaneName } from "./pane";
import { Row, type Editing } from "./tree-row";
import { ValueItems } from "./value-menu";

const LEVELS = [1, 2, 3, 4, 5, 6];

function Folding() {
  const { doc } = useDesk();
  const fold = async (input: Parameters<typeof doc.fold>[0]) => {
    await doc.fold(input);
    if (doc.snapshot().limited) toast.info(t("Not everything could be opened: the tree shows at most {count} rows.", { count: numberLabel(600_000) }), { id: "limit" });
  };
  return (
    <Menu label="Expand and collapse" className="icon-btn" button={<ChevronsDownUp size={18} aria-hidden="true" />} end>
      <MenuItem onSelect={() => void fold({ node: 0, all: true, open: true })}>Expand all</MenuItem>
      <MenuItem onSelect={() => void fold({ depth: 1 })}>Collapse all</MenuItem>
      <hr />
      <p className="menu-title">Expand to depth</p>
      <div className="menu-levels" role="group" aria-label="Expand to depth">
        {LEVELS.map((depth) => (
          <button key={depth} type="button" className="menu-item" onClick={() => void fold({ depth })}>
            {depth}
          </button>
        ))}
      </div>
    </Menu>
  );
}

/** The document as a tree. Values, names and their order can be changed right in it. */
function Tree() {
  const desk = useDesk();
  const { doc } = desk;
  const state = useDocument(doc);
  const { selection, chosen, rows, finding } = state;
  const id = useId();
  const coarse = useMedia("(pointer: coarse)");
  const height = coarse ? 44 : 27;
  const { attach, box, from, to, show, page } = useVirtual(rows, height);
  const input = useMemo(() => [{ from, to }] as [{ from: number; to: number }], [from, to]);
  const answer = useAnswer(doc.engine, stampOf(state), "rows", state.summary ? input : null);
  const menu = useRef<MenuHandle>(null);
  const [editing, setEditing] = useState<{ what: Editing; node: number; version: number; start: string } | null>(null);
  const at = selection?.row ?? -1;

  const group = t("Tree");
  useCommands([
    { id: "tree-rows", title: t("Row above or below"), group, keys: ["up", "down"] },
    { id: "tree-open", title: t("Open a branch, or go into it"), group, keys: "right" },
    { id: "tree-close", title: t("Close a branch, or go out of it"), group, keys: "left" },
    { id: "tree-ends", title: t("First or last row"), group, keys: ["home", "end"] },
    { id: "tree-rename", title: t("Rename"), group, keys: "f2" },
  ]);

  const follow = useEffectEvent(() => {
    if (at >= 0) show(at, chosen.by === "tree" ? "nearest" : "center");
  });
  useEffect(() => follow(), [chosen]);

  const choose = (row: TreeRow) => doc.select({ node: row.node, start: row.start, version: answer?.version ?? state.version }, "tree");
  const goRow = async (index: number) => {
    const wanted = Math.max(0, Math.min(rows - 1, index));
    const row = answer?.rows[wanted - answer.from] ?? (await doc.engine.ask("rows", { from: wanted, to: wanted + 1 })).rows[0];
    if (row) await choose(row);
  };
  const toggle = (node: number, open?: boolean) => void doc.fold({ node, open });

  const edit = async (what: Editing) => {
    const now = doc.snapshot().selection;
    if (!now) return;
    if (what === "name" ? now.inside !== OBJECT : now.kind <= ARRAY || now.cut || /[\r\n]/.test(now.words ?? "") || (now.words ?? "").length > 160) {
      if (what === "value") await changeValue(desk);
      return;
    }
    setEditing({ what, node: now.node, version: now.version, start: what === "name" ? (now.name ?? "") : now.kind === TEXT ? (now.words ?? "") : (now.raw ?? "") });
  };
  const edited = (typed: string | null) => {
    if (!editing) return;
    setEditing(null);
    box.current?.focus();
    if (typed === null || typed === editing.start) return;
    void (editing.what === "name" ? renameValue(doc, typed, "tree") : typeOver(doc, typed, "tree"));
  };

  const keys = (event: KeyboardEvent) => {
    if (!selection || event.target !== event.currentTarget) return;
    const { key, altKey, ctrlKey, metaKey } = event;
    const mod = ctrlKey || metaKey;
    const holds = selection.kind <= ARRAY && selection.count > 0;
    const open = answer?.rows[at - answer.from]?.open ?? false;
    const act = (): unknown => {
      if (mod) return key.toLowerCase() === "c" && getSelection()?.isCollapsed !== false ? copyValue(doc) : false;
      if (altKey) return key === "ArrowUp" ? moveValue(doc, -1, "tree") : key === "ArrowDown" ? moveValue(doc, 1, "tree") : false;
      switch (key) {
        case "ArrowDown":
          return goRow(at + 1);
        case "ArrowUp":
          return goRow(at - 1);
        case "PageDown":
          return goRow(at + page);
        case "PageUp":
          return goRow(at - page);
        case "Home":
          return goRow(0);
        case "End":
          return goRow(rows - 1);
        case "ArrowRight":
          return holds ? (open ? goRow(at + 1) : toggle(selection.node, true)) : null;
        case "ArrowLeft": {
          if (holds && open) return toggle(selection.node, false);
          const parent = selection.trail.at(-2);
          return parent ? doc.goTo(parent.node, "tree") : null;
        }
        case " ":
          return holds ? toggle(selection.node) : null;
        case "Enter":
          return edit("value");
        case "F2":
          return edit("name");
        case "Delete":
        case "Backspace":
          return removeValue(doc, "tree");
        case "+":
          return addValue(desk);
        case "ContextMenu":
          return null;
        default:
          return false;
      }
    };
    if (act() !== false) event.preventDefault();
  };

  const shown = answer?.rows ?? [];
  return (
    <>
      <div ref={attach} className="rows" role={rows ? "tree" : "group"} tabIndex={0} dir="ltr" aria-label={t("JSON tree")} aria-activedescendant={at >= 0 && selection ? `${id}-${selection.node}` : undefined} data-user-content="" translate="no" onKeyDown={keys}>
        <div role="presentation" style={{ height: rows * height }}>
          {shown.map((row, k) => (
            <Row
              key={row.node}
              id={`${id}-${row.node}`}
              row={row}
              top={((answer?.from ?? 0) + k) * height}
              height={height}
              chosen={selection?.node === row.node && answer?.version === selection.version}
              whole={state.name || t("whole document")}
              editing={editing?.node === row.node && editing.version === answer?.version ? editing : null}
              onChoose={() => void choose(row)}
              onToggle={() => {
                if (answer?.version === state.version) toggle(row.node);
              }}
              onOpenMenu={(event) => menu.current?.openAt(event.clientX, event.clientY)}
              onEdit={(what) => void choose(row).then(() => edit(what))}
              onEdited={edited}
            />
          ))}
        </div>
      </div>
      <Menu ref={menu} label="More for this value">
        <ValueItems from="tree" />
      </Menu>
      {state.slow === "reading" && !state.summary ? <p className="pane-empty">Reading the document…</p> : null}
      {rows === 0 && !state.reading ? <p className="pane-empty">{state.length ? "There is nothing to show here: the text is broken from the first character." : "The tree grows here as soon as there is a document."}</p> : null}
      <p className="sr" aria-live="polite" data-user-content="">
        {finding && finding.at >= 0 && selection && chosen.by === "find" ? pathLabel(selection.path) : ""}
      </p>
    </>
  );
}

/** Tree and list of matches share one place: both are ways to walk through the document. */
export function TreePane({ only, onOnly }: { only: PaneName | null; onOnly: (name: PaneName | null) => void }) {
  const desk = useDesk();
  const { finding, selection } = useDocument(desk.doc);
  // The list opens by itself for a JSONPath, because then the answer is what somebody wants to see.
  const [face, setFace] = useState<{ for: Finding["typed"]; matches: boolean } | null>(null);
  const result = finding?.result ?? null;
  const matches = result !== null && !result.error && (face && face.for === finding?.typed ? face.matches : result.kind === "path");
  const turn = (to: boolean) => setFace(finding ? { for: finding.typed, matches: to } : null);
  return (
    <Pane
      name="tree"
      only={only}
      onOnly={onOnly}
      title={
        result && !result.error ? (
          <span className="faces">
            <button type="button" aria-pressed={!matches} onClick={() => turn(false)}>
              Tree
            </button>
            <button type="button" aria-pressed={matches} onClick={() => turn(true)}>
              {countLabel(result.total, "{count} match", "{count} matches", { plus: result.truncated })}
            </button>
          </span>
        ) : (
          "Tree"
        )
      }
      tools={
        matches ? (
          <span className="matches-time" data-user-content="">
            {timeLabel(result.time)}
          </span>
        ) : (
          <>
            <button type="button" className="icon-btn" aria-label="Add a value" title="Add a value" disabled={!selection} onClick={() => addValue(desk)}>
              <Plus size={18} aria-hidden="true" />
            </button>
            <Folding />
          </>
        )
      }
    >
      {matches && finding ? <Matches finding={finding} /> : <Tree />}
    </Pane>
  );
}

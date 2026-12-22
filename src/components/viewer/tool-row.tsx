"use client";
import { ChevronDown, Redo2, Undo2 } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { t } from "@/i18n";
import { useDocument } from "@/lib/use-document";
import { redo, undo } from "./actions";
import { useDesk, type Tool } from "./desk";

export const TOOLS: readonly { id: Tool; name: string; about: string }[] = [
  { id: "inspect", name: "Inspect", about: "Text, tree and map of one document" },
  { id: "table", name: "Table", about: "Sort, filter and edit a list" },
  { id: "compare", name: "Compare", about: "What changed between two documents" },
  { id: "convert", name: "Convert", about: "JSON, YAML, CSV and TypeScript" },
  { id: "schema", name: "Schema", about: "Describe the data, or check it" },
];

/** The tools at the start, what they work on at the end. Export is always the last button of the row. */
export function ToolRow({ openMenu, exportMenu }: { openMenu: ReactNode; exportMenu: ReactNode }) {
  const { doc, tool, go } = useDesk();
  const state = useDocument(doc);
  const current = TOOLS.find(({ id }) => id === tool) ?? TOOLS[0];
  // Comparing and converting happens in fields that have their own way back.
  const steps = tool !== "compare" && tool !== "convert";

  const keys = (event: KeyboardEvent<HTMLElement>) => {
    const forward = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = forward === "ArrowRight" ? "ArrowLeft" : "ArrowRight";
    const at = TOOLS.indexOf(current);
    const next = event.key === forward ? (at + 1) % TOOLS.length : event.key === back ? (at - 1 + TOOLS.length) % TOOLS.length : event.key === "Home" ? 0 : event.key === "End" ? TOOLS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    go(TOOLS[next].id);
    event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next].focus();
  };

  return (
    <div className="tool-row">
      <div className="tool-tabs" role="tablist" aria-label="Tools" onKeyDown={keys}>
        {TOOLS.map(({ id, name }) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={id === tool} aria-controls="tool" tabIndex={id === tool ? 0 : -1} onClick={() => go(id)}>
            {name}
          </button>
        ))}
      </div>
      <Menu
        label="Tools"
        worded
        className="tool-switch"
        button={
          <>
            <span>{current.name}</span>
            <ChevronDown size={18} aria-hidden="true" />
          </>
        }
      >
        {TOOLS.map(({ id, name, about }) => (
          <MenuItem key={id} more={about} chosen={id === tool} onSelect={() => go(id)}>
            {name}
          </MenuItem>
        ))}
      </Menu>
      <div className="tool-end">
        {openMenu}
        {steps ? (
          <>
            <button type="button" className="icon-btn" aria-label="Undo" title={state.undo ? t("Undo: {what}", { what: state.undo }) : t("There is nothing to undo.")} disabled={!state.undo} onClick={() => undo(doc)}>
              <Undo2 size={19} aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn" aria-label="Redo" title={state.redo ? t("Redo: {what}", { what: state.redo }) : t("There is nothing to redo.")} disabled={!state.redo} onClick={() => redo(doc)}>
              <Redo2 size={19} aria-hidden="true" />
            </button>
          </>
        ) : null}
        {exportMenu}
      </div>
    </div>
  );
}

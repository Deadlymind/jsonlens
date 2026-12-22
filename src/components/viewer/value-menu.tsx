"use client";
import { ArrowDown, ArrowUp, Braces, Copy, CopyPlus, ListTree, PenLine, Plus, Slash, Table2, Trash2, ZoomIn } from "lucide-react";
import { MenuItem } from "@/components/ui/menu";
import { t } from "@/i18n";
import { useCommands } from "@/kit";
import type { Origin } from "@/lib/document";
import { ARRAY } from "@/lib/json/scan";
import { useDocument } from "@/lib/use-document";
import { addValue, changeValue, copyPath, copyValue, duplicateValue, moveValue, removeValue } from "./actions";
import { useDesk, type Desk } from "./desk";

/** The same for the keyboard and the palette, wherever the focus is. */
export function useValueCommands(desk: Desk, active: boolean): void {
  const { doc } = desk;
  const { selection } = useDocument(doc);
  const group = t("Selected value");
  const when = active && selection !== null;
  const inside = when && selection.inside >= 0;
  useCommands([
    { id: "change-value", title: t("Change the value"), group, keys: inside ? "enter" : undefined, when, also: "edit rename", run: () => void changeValue(desk) },
    { id: "add-value", title: selection && selection.kind > ARRAY ? t("Add after this") : t("Add inside"), group, keys: "plus", when, also: "insert new", run: () => addValue(desk) },
    { id: "move-up", title: t("Move up"), group, keys: "alt+up", when: inside, run: () => void moveValue(doc, -1, "path") },
    { id: "move-down", title: t("Move down"), group, keys: "alt+down", when: inside, run: () => void moveValue(doc, 1, "path") },
    { id: "remove-value", title: t("Remove"), group, keys: "delete", when: inside, also: "delete", run: () => void removeValue(doc, "path") },
    { id: "duplicate-value", title: t("Duplicate"), group, when: inside, run: () => void duplicateValue(doc, "path") },
    { id: "copy-value", title: t("Copy value"), group, when, run: () => void copyValue(doc) },
    { id: "copy-path", title: t("Copy path"), group, when: inside, run: () => copyPath(doc, "path") },
    { id: "copy-jsonpath", title: t("Copy JSONPath"), group, when, run: () => copyPath(doc, "jsonpath") },
    { id: "copy-pointer", title: t("Copy JSON Pointer"), group, when: inside, run: () => copyPath(doc, "pointer") },
  ]);
}

/** Everything for the selected value. The same list in the tree, on the map and on the phone. */
export function ValueItems({ from }: { from: Origin }) {
  const desk = useDesk();
  const { doc, setZoom, go } = desk;
  const { selection } = useDocument(doc);
  if (!selection) return null;
  const { kind, count, inside, order, siblings, path } = selection;
  const holds = kind <= ARRAY;
  const alone = inside < 0;
  return (
    <>
      <p className="menu-title data" data-user-content="" translate="no">
        {selection.trail.at(-1)?.name ?? (alone ? doc.meta.name : `[${order}]`)}
      </p>
      <MenuItem icon={<PenLine size={18} aria-hidden="true" />} keys="enter" onSelect={() => void changeValue(desk)}>
        Change the value
      </MenuItem>
      <MenuItem icon={<Plus size={18} aria-hidden="true" />} keys="plus" onSelect={() => addValue(desk)}>
        {holds ? "Add inside" : "Add after this"}
      </MenuItem>
      <hr />
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} onSelect={() => void copyValue(doc)}>
        Copy value
      </MenuItem>
      <MenuItem icon={<ListTree size={18} aria-hidden="true" />} onSelect={() => copyPath(doc, "path")}>
        Copy path
      </MenuItem>
      <MenuItem icon={<Braces size={18} aria-hidden="true" />} onSelect={() => copyPath(doc, "jsonpath")}>
        Copy JSONPath
      </MenuItem>
      <MenuItem icon={<Slash size={18} aria-hidden="true" />} onSelect={() => copyPath(doc, "pointer")}>
        Copy JSON Pointer
      </MenuItem>
      {holds && count > 0 ? (
        <>
          <hr />
          <MenuItem
            icon={<ZoomIn size={18} aria-hidden="true" />}
            onSelect={() => {
              setZoom(alone ? null : { path, run: null });
              go("inspect");
            }}
          >
            Fill the map with this
          </MenuItem>
          <MenuItem icon={<Table2 size={18} aria-hidden="true" />} onSelect={() => go("table")}>
            Show as a table
          </MenuItem>
        </>
      ) : null}
      {alone ? null : (
        <>
          <hr />
          <MenuItem icon={<CopyPlus size={18} aria-hidden="true" />} onSelect={() => void duplicateValue(doc, from)}>
            Duplicate
          </MenuItem>
          <MenuItem icon={<ArrowUp size={18} aria-hidden="true" />} keys="alt+up" disabled={order === 0} onSelect={() => void moveValue(doc, -1, from)}>
            Move up
          </MenuItem>
          <MenuItem icon={<ArrowDown size={18} aria-hidden="true" />} keys="alt+down" disabled={order === siblings - 1} onSelect={() => void moveValue(doc, 1, from)}>
            Move down
          </MenuItem>
          <MenuItem icon={<Trash2 size={18} aria-hidden="true" />} keys="delete" onSelect={() => void removeValue(doc, from)}>
            Remove
          </MenuItem>
        </>
      )}
    </>
  );
}

"use client";
import { useMemo } from "react";
import type { JsonDocument } from "@/lib/document";
import type { TableInfo } from "@/lib/json/session";
import { useDocument } from "@/lib/use-document";
import { t } from "@/i18n";
import { stampOf, useAnswer } from "./desk";
import type { TableView } from "./work";

export interface TableChoice {
  node: number;
  /** As text, to tell them apart. */
  key: string;
  path: (string | number)[];
  count: number;
}

export interface TableData {
  /** Whether it is known which lists there are. A long document has to be read first. */
  known: boolean;
  info: TableInfo | null;
  /** Lists in the document that make sense as a table. */
  choices: TableChoice[];
  /** Columns that are not hidden, by their place in `info.columns`. */
  shown: number[];
  /** The others, by their key. */
  hidden: readonly string[];
  /** What a file of this table is called. */
  name: string;
}

const NOTHING: [] = [];

/** The list that is open as a table: the one somebody asked for, or the one around the selected value. */
export function useTable(doc: JsonDocument, view: TableView, active: boolean): TableData {
  const state = useDocument(doc);
  const stamp = active ? stampOf(state) : null;
  const found = useAnswer(doc.engine, stamp, "tables", state.summary ? NOTHING : null);
  const { selection } = state;

  const source = useMemo(() => {
    if (!found) return -1;
    const around = selection?.trail.map(({ node }) => node).toReversed() ?? [];
    if (view.path) {
      const wanted = JSON.stringify(view.path);
      // For as long as the selection stays inside the list that was asked for.
      const asked = found.find(({ path }) => JSON.stringify(path) === wanted)?.node ?? (selection && JSON.stringify(selection.path) === wanted ? selection.node : undefined);
      if (asked !== undefined && (around.includes(asked) || asked === selection?.node)) return asked;
    }
    // Lists of objects first: a list of plain numbers is mostly a cell of a larger table.
    const rich = new Set(found.filter(({ objects }) => objects).map(({ node }) => node));
    const near = around.find((node) => rich.has(node)) ?? around.find((node) => found.some((one) => one.node === node));
    return near ?? found[0]?.node ?? -1;
  }, [found, selection, view.path]);

  const { sort, filters, hidden } = view;
  const input = useMemo((): [{ source: number; view: { sort: TableView["sort"]; filters: Record<string, string> } }] => [{ source, view: { sort, filters } }], [source, sort, filters]);
  const info = useAnswer(doc.engine, stamp, "openTable", source >= 0 ? input : null);
  const shown = useMemo(() => (info ? info.columns.flatMap(({ key }, k) => (hidden.includes(key) ? [] : [k])) : []), [info, hidden]);
  const choices = useMemo(() => (found ?? []).map(({ node, path, count }) => ({ node, path, count, key: JSON.stringify(path) })), [found]);
  const last = info?.path.at(-1);
  return { known: found !== null, info, choices, shown, hidden, name: last === undefined ? state.name.replace(/\.[a-z0-9]+$/i, "") : typeof last === "string" ? last : t("table") };
}

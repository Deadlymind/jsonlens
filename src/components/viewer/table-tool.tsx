"use client";
import { ArrowDown, ArrowDownUp, ArrowUp, Columns3, FilterX } from "lucide-react";
import { useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { blockTone } from "@/components/map/layers";
import { Menu, MenuItem, type MenuHandle } from "@/components/ui/menu";
import { useMedia } from "@/components/ui/use-media";
import { useVirtual } from "@/components/ui/use-virtual";
import { t } from "@/i18n";
import { toast, useCommands } from "@/kit";
import type { PathSegment } from "@/lib/json/paths";
import { ARRAY, NULL, NUMBER, TEXT } from "@/lib/json/scan";
import type { TableCell, TableRow } from "@/lib/json/session";
import type { Column } from "@/lib/json/table";
import { typedOver } from "@/lib/json/typed";
import { attempt } from "@/lib/attempt";
import { useDocument } from "@/lib/use-document";
import { columnWidths } from "@/lib/widths";
import { countLabel, exactLabel, factsLabel, numberLabel, pathLabel, roundLabel } from "@/lib/words";
import { changeValue, removeValue, typeOver } from "./actions";
import { stampOf, useAnswer, useDesk } from "./desk";
import { InlineField } from "./inline-field";
import type { TableData } from "./use-table";
import { ValueItems } from "./value-menu";
import type { TableView } from "./work";

/** What is around the words: space, and in the head the sign for sorting. */
const AROUND = 23;
const AROUND_NAME = 45;
const LABEL = 62;

const toneOf = (kind: number) => (kind === TEXT ? "t-text" : kind === NUMBER ? "t-number" : kind === NULL ? "t-null" : kind > NUMBER ? "t-bool" : kind < 0 ? "none" : "t-mark");

/** Scroll sideways just far enough to see a column, which must not hide behind the names of the rows. */
function revealColumn(grid: HTMLElement | null, start: number, width: number) {
  if (!grid) return;
  if (start - LABEL < grid.scrollLeft) grid.scrollLeft = start - LABEL;
  else if (start + width > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = start + width - grid.clientWidth;
}

interface Spot {
  row: number;
  column: number;
}

/** What is in a column, drawn to scale: a piece for each kind of value, and nothing where rows have none. */
function Share({ column: { kinds, filled }, rows }: { column: Column; rows: number }) {
  return (
    <span className="grid-share" title={factsLabel([t("{count} filled", { count: numberLabel(filled) }), t("{count} empty", { count: numberLabel(rows - filled) })])}>
      {kinds.map((count, kind) => (count ? <i key={kind} className={kind <= ARRAY ? "holds" : `b-${blockTone(kind)}`} style={{ width: `${(count / rows) * 100}%` }} /> : null))}
    </span>
  );
}

/** Totals of the column with the selected cell. */
function ColumnFacts({ stamp, list, column, name }: { stamp: object | null; list: string; column: number; name: string }) {
  const { doc } = useDesk();
  const input = useMemo((): [{ column: number }] => [{ column }], [column]);
  const facts = useAnswer(doc.engine, stamp, "columnSummary", input, `${list} ${column}`);
  return (
    <p className="table-facts" data-user-content="">
      <strong className="data">{name}</strong>
      {facts ? (
        <>
          <span>{t("{count} filled", { count: numberLabel(facts.filled) })}</span>
          <span>{t("{count} empty", { count: numberLabel(facts.empty) })}</span>
        </>
      ) : null}
      {facts?.numbers ? (
        <>
          <span>{t("smallest {value}", { value: exactLabel(facts.least) })}</span>
          <span>{t("largest {value}", { value: exactLabel(facts.most) })}</span>
          <span>{t("average {value}", { value: roundLabel(Number(facts.sum) / facts.numbers) })}</span>
          <span>{t("sum {value}", { value: exactLabel(facts.sum) })}</span>
        </>
      ) : null}
    </p>
  );
}

/** A list of the document as rows and columns. Sorting and hiding only change the view, typing changes the document. */
export function TableTool({ table, view, onView }: { table: TableData; view: TableView; onView: (view: TableView) => void }) {
  const desk = useDesk();
  const { doc } = desk;
  const state = useDocument(doc);
  const { selection, chosen, summary } = state;
  const { info, choices, shown } = table;
  const coarse = useMedia("(pointer: coarse)");
  const height = coarse ? 44 : 30;
  /** The head has a button, a field and the bar in it. */
  const head = coarse ? 99 : 77;
  /** Phones show larger letters. */
  const letter = useMedia("(max-width: 759px)") ? 8.75 : 8.15;
  const count = info?.rows ?? 0;
  const { attach, box, element, from, to, show, page } = useVirtual(count, height, { head, guess: 30 });
  const menu = useRef<MenuHandle>(null);
  const [editing, setEditing] = useState<(Spot & { start: string }) | null>(null);
  /** Somebody writes a filter: then the line below says what can be asked. */
  const [filtering, setFiltering] = useState(false);
  const [side, setSide] = useState({ left: 0, width: 1200 });

  // ---- filters: typed at once, used a moment later ----
  const [typed, setTyped] = useState<{ of: string; filters: Record<string, string> }>({ of: "", filters: view.filters });
  const place = info ? JSON.stringify(info.path) : "";
  const filters = typed.of === place ? typed.filters : view.filters;
  const settled = useDeferredValue(filters);
  const filter = (key: string, words: string) => {
    const next = { ...filters, [key]: words };
    if (!words) delete next[key];
    setTyped({ of: place, filters: next });
  };
  const give = useEffectEvent(() => {
    if (settled !== view.filters && typed.of === place) onView({ ...view, filters: settled });
  });
  useEffect(() => {
    const timer = setTimeout(() => give(), (summary?.length ?? 0) > 300_000 ? 220 : 0);
    return () => clearTimeout(timer);
  }, [settled, summary?.length]);

  // ---- what is on screen ----
  const rowsInput = useMemo((): [{ from: number; to: number; columns: number[] }] => [{ from, to, columns: shown }], [from, to, shown]);
  const stamp = stampOf(state) && info ? info : null;
  const rows = useAnswer(doc.engine, stamp, "tableRows", info ? rowsInput : null, place) ?? [];
  // The first rows decide how many letters a column has room for. It keeps that width while somebody sorts and filters.
  const [wants, setWants] = useState<{ of: string; list: { name: number; cell: number }[] } | null>(null);
  if (info && rows.length && wants?.of !== `${place} ${shown.join()}`) {
    const list = shown.map((column, k) => ({ name: (info.columns[column].key || "value").length, cell: Math.max(...rows.slice(0, 60).map(({ cells }) => cells[k]?.text.length ?? 0)) }));
    setWants({ of: `${place} ${shown.join()}`, list });
  }
  const widths =
    wants?.list.length === shown.length
      ? columnWidths(
          wants.list.map(({ name, cell }) => Math.max(name * letter + AROUND_NAME, cell * letter + AROUND)),
          side.width - LABEL,
        )
      : shown.map(() => 120);
  const starts: number[] = [];
  let total = LABEL;
  for (const width of widths) {
    starts.push(total);
    total += width;
  }
  // Only the columns in sight exist, as with the rows: a table may have hundreds of them.
  const firstColumn = Math.max(0, starts.findIndex((start, k) => start + widths[k] > side.left) - 2);
  let lastColumn = shown.length;
  while (lastColumn > firstColumn + 1 && starts[lastColumn - 1] > side.left + side.width) lastColumn--;
  lastColumn = Math.min(shown.length, lastColumn + 2);
  const columns = shown.slice(firstColumn, lastColumn).map((column, k) => ({ column, k: firstColumn + k, key: info?.columns[column].key ?? "" }));

  // ---- following the selection ----
  const node = selection?.node ?? 0;
  const whereInput = useMemo((): [{ node: number }] => [{ node }], [node]);
  const where = useAnswer(doc.engine, stamp, "tableRowOf", whereInput);
  const at: Spot = { row: where?.row ?? -1, column: where && where.column >= 0 ? shown.indexOf(where.column) : -1 };
  const reveal = (row: number, column: number) => {
    show(row);
    if (column >= 0) revealColumn(box.current, starts[column] ?? 0, widths[column] ?? 0);
  };
  const follow = useEffectEvent(() => {
    if (at.row >= 0 && chosen.by !== "table") reveal(at.row, at.column);
  });
  const known = where !== null;
  useEffect(() => {
    if (known) follow();
  }, [chosen, known, count]);

  /** The place of the keyboard when the chosen value has no cell of its own, such as a missing one. */
  const [spot, setSpot] = useState<Spot | null>(null);
  const here = spot ?? (at.row >= 0 ? { row: at.row, column: Math.max(0, at.column) } : null);

  /** The line below the table can grow. A chosen row that was in sight must not end up under the edge. */
  const stay = useEffectEvent((was: number, is: number) => {
    const end = head + ((here?.row ?? -1) + 1) * height;
    if (here && end <= was && end > is) show(here.row);
  });
  useEffect(() => {
    if (!element) return;
    let room = element.clientHeight;
    const measure = () => {
      const { scrollLeft: left, scrollTop: top, clientWidth: width, clientHeight } = element;
      setSide((old) => (Math.abs(old.left - left) < 40 && old.width === width ? old : { left, width }));
      if (clientHeight < room) stay(top + room, top + clientHeight);
      room = clientHeight;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [element]);
  const rowAt = async (index: number): Promise<TableRow | null> => rows[index - from] ?? (await doc.engine.ask("tableRows", { from: index, to: index + 1, columns: shown }))[0] ?? null;

  const choose = async ({ row, column }: Spot): Promise<{ line: TableRow; cell: TableCell | null } | null> => {
    if (!info || info.version !== state.version) return null;
    const line = await rowAt(row);
    if (!line) return null;
    const cell = column >= 0 ? (line.cells[column] ?? null) : null;
    reveal(row, column);
    if (cell && cell.node >= 0) {
      setSpot(null);
      await doc.goTo(cell.node, "table");
    } else {
      setSpot(column >= 0 ? { row, column } : null);
      await doc.goTo(line.node, "table");
    }
    return { line, cell };
  };

  const edit = async (spotted: Spot) => {
    const found = await choose(spotted);
    if (!found || spotted.column < 0) return;
    const { cell } = found;
    const now = doc.snapshot().selection;
    if (cell && cell.node >= 0 && (cell.kind <= ARRAY || !now || now.cut || (now.words ?? "").length > 400 || /[\r\n]/.test(now.words ?? ""))) {
      await changeValue(desk);
      return;
    }
    setEditing({ ...spotted, start: !cell || cell.node < 0 ? "" : cell.kind === TEXT ? (now?.words ?? "") : (now?.raw ?? "") });
  };

  /** A cell that is empty because the row has no such name: make it, with everything that leads to it. */
  const fill = async (line: TableRow, path: readonly PathSegment[], text: string) => {
    const row = await doc.engine.ask("detail", { node: line.node });
    if (!row) return;
    let known = path.length - 1;
    let parent = await doc.engine.ask("detail", { path: [...row.path, ...path.slice(0, known)] });
    while (!parent && known > 0) parent = await doc.engine.ask("detail", { path: [...row.path, ...path.slice(0, --known)] });
    if (!parent) return;
    /** A place in a list needs everything before it as well. */
    const around = (value: string, name: PathSegment) => (typeof name === "number" ? `[${"null,".repeat(name)}${value}]` : `{${JSON.stringify(name)}:${value}}`);
    const inner = path.slice(known + 1).reduceRight(around, typedOver(text, null));
    const holder = parent;
    const next = path[known];
    const options = { origin: "table", label: t("Add {name}", { name: path.join(".") }) } as const;
    const gap = holder.kind === ARRAY && typeof next === "number" ? next - holder.count : 0;
    await attempt(async () => {
      if (holder.kind === NULL) await doc.edit(() => ({ do: "set", node: holder.node, value: around(inner, next) }), options);
      else if (gap > 0) {
        const now = (await doc.engine.ask("raw", { node: holder.node })).trim().slice(1, -1);
        await doc.edit(() => ({ do: "set", node: holder.node, value: `[${now}${now.trim() ? "," : ""}${"null,".repeat(gap)}${inner}]` }), options);
      } else await doc.edit(() => ({ do: "add", parent: holder.node, at: holder.count, name: holder.kind === ARRAY ? null : String(next), value: inner }), options);
    });
  };

  const edited = async (text: string | null) => {
    const last = editing;
    if (!last || !info) return;
    setEditing(null);
    box.current?.focus({ preventScroll: true });
    if (text === null || text === last.start) return;
    const line = await rowAt(last.row);
    const cell = line?.cells[last.column];
    if (line && (!cell || cell.node < 0)) await fill(line, info.columns[shown[last.column]].path, text);
    else await typeOver(doc, text, "table");
  };

  const sortBy = (key: string) => {
    const { sort } = view;
    onView({ ...view, filters: settled, sort: sort?.key !== key ? { key, down: false } : sort.down ? null : { key, down: true } });
  };

  const group = t("Table");
  useCommands([
    { id: "table-cells", title: t("Next cell in this direction"), group, keys: ["up", "down", "left", "right"] },
    { id: "table-ends", title: t("First or last column"), group, keys: ["home", "end"] },
    { id: "table-edit", title: t("Change the cell"), group, keys: ["enter", "f2"] },
  ]);
  const keys = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || !count) return;
    const { key, ctrlKey, metaKey } = event;
    if (ctrlKey || metaKey || event.altKey) return;
    const now = here ?? { row: 0, column: 0 };
    const move = (row: number, column: number) => void choose({ row: Math.max(0, Math.min(count - 1, row)), column: Math.max(0, Math.min(shown.length - 1, column)) });
    const acts: Record<string, () => void> = {
      ArrowDown: () => move(now.row + (here ? 1 : 0), now.column),
      ArrowUp: () => move(now.row - 1, now.column),
      ArrowRight: () => move(now.row, now.column + 1),
      ArrowLeft: () => move(now.row, now.column - 1),
      PageDown: () => move(now.row + page, now.column),
      PageUp: () => move(now.row - page, now.column),
      Home: () => move(now.row, 0),
      End: () => move(now.row, shown.length - 1),
      Enter: () => void edit(now),
      F2: () => void edit(now),
      Delete: () => {
        if (!spot) void removeValue(doc, "table");
      },
    };
    acts[key]?.();
    if (acts[key]) event.preventDefault();
  };

  const openMenu = (event: MouseEvent, spotted: Spot) => {
    event.preventDefault();
    const { clientX, clientY } = event;
    void choose(spotted).then(() => menu.current?.openAt(clientX, clientY));
  };

  if (!choices.length && !info) {
    return (
      <div className="panes table-tool">
        <p className="pane-empty">{!table.known ? "Reading the document…" : summary?.empty ? "Paste or open a document first." : "There is no list in this document, so there is nothing to show as a table."}</p>
      </div>
    );
  }

  const named = Object.keys(filters).length;
  const filled = here && here.column >= 0 ? shown[here.column] : -1;
  return (
    <div className="panes table-tool">
      <div className="pane-head table-head">
        <select
          className="field data"
          translate="no"
          aria-label={t("List")}
          value={place}
          data-user-content=""
          onChange={(event) => {
            const path = JSON.parse(event.target.value) as (string | number)[];
            onView({ ...view, path, sort: null, filters: {} });
            setSpot(null);
            void doc.select({ path }, "path");
          }}
        >
          {info && !choices.some(({ key }) => key === place) ? <option value={place}>{pathLabel(info.path)}</option> : null}
          {choices.map(({ key, path, count: rows }) => (
            <option key={key} value={key}>
              {`${pathLabel(path)} (${numberLabel(rows)})`}
            </option>
          ))}
        </select>
        <p className="table-count" data-user-content="">
          {info ? (info.rows === info.all ? countLabel(info.all, "{count} row", "{count} rows") : t("{count} of {all} rows", { count: numberLabel(info.rows), all: numberLabel(info.all) })) : ""}
        </p>
        {named ? (
          <button
            type="button"
            className="btn small"
            onClick={() => {
              setTyped({ of: place, filters: {} });
              onView({ ...view, filters: {} });
            }}
          >
            <FilterX size={16} aria-hidden="true" />
            Clear filters
          </button>
        ) : null}
        <Menu
          label="Columns"
          worded
          end
          className="btn small table-columns"
          button={
            <>
              <Columns3 size={16} aria-hidden="true" />
              <span>Columns</span>
            </>
          }
        >
          <MenuItem stays disabled={!view.hidden.length} onSelect={() => onView({ ...view, hidden: [] })}>
            Show all columns
          </MenuItem>
          <hr />
          <div data-user-content="">
            {(info?.columns ?? []).map(({ key, filled: has }) => {
              const on = !view.hidden.includes(key);
              return (
                <MenuItem key={key} stays chosen={on} more={countLabel(has, "{count} filled", "{count} filled")} onSelect={() => (on && shown.length === 1 ? toast.info(t("One column has to stay."), { id: "trouble" }) : onView({ ...view, hidden: on ? [...view.hidden, key] : view.hidden.filter((one) => one !== key) }))}>
                  <code>{key || t("value")}</code>
                </MenuItem>
              );
            })}
          </div>
        </Menu>
      </div>

      <div ref={attach} className="grid" role="grid" tabIndex={0} dir="ltr" aria-label={t("Table")} aria-rowcount={count + 1} aria-colcount={shown.length + 1} aria-activedescendant={here ? `cell-${here.row}-${here.column}` : undefined} data-user-content="" translate="no" onKeyDown={keys}>
        <div className="grid-head" role="row" aria-rowindex={1} style={{ width: total, height: head }}>
          <span className="grid-corner" role="columnheader" style={{ width: LABEL }}>
            <span className="sr">{t("Row")}</span>
          </span>
          {columns.map(({ column, k, key }) => {
            const sorted = view.sort?.key === key ? (view.sort.down ? "descending" : "ascending") : "none";
            return (
              <div key={key} role="columnheader" aria-colindex={k + 2} aria-sort={sorted} className="grid-column" style={{ left: starts[k], width: widths[k] }}>
                <button type="button" title={t("Sort by {name}", { name: key || t("value") })} onClick={() => sortBy(key)}>
                  <b>{key || t("value")}</b>
                  {sorted === "none" ? <ArrowDownUp size={13} aria-hidden="true" className="rest" /> : sorted === "ascending" ? <ArrowUp size={14} aria-hidden="true" /> : <ArrowDown size={14} aria-hidden="true" />}
                </button>
                <input value={filters[key] ?? ""} placeholder={t("Filter")} aria-label={t("Filter {name}", { name: key || t("value") })} spellCheck={false} autoComplete="off" autoCapitalize="off" onFocus={() => setFiltering(true)} onBlur={() => setFiltering(false)} onChange={(event) => filter(key, event.target.value)} />
                {info ? <Share column={info.columns[column]} rows={info.all} /> : null}
              </div>
            );
          })}
        </div>
        <div role="presentation" className="grid-body" style={{ height: count * height, width: total }}>
          {rows.map((row, i) => {
            const index = from + i;
            return (
              <div key={row.node} role="row" aria-rowindex={index + 2} className={index === here?.row ? "grid-row chosen" : "grid-row"} style={{ top: index * height, height }}>
                <div role="rowheader" className="grid-label" style={{ width: LABEL }} onClick={() => void choose({ row: index, column: -1 })} onContextMenu={(event) => openMenu(event, { row: index, column: -1 })}>
                  {row.label}
                </div>
                {columns.map(({ k }) => {
                  const cell = row.cells[k];
                  const mine = index === here?.row && k === here.column && (spot !== null || at.column >= 0);
                  return (
                    <div
                      key={k}
                      id={`cell-${index}-${k}`}
                      role="gridcell"
                      aria-colindex={k + 2}
                      aria-selected={mine}
                      className={`cell ${toneOf(cell?.kind ?? -1)}`}
                      style={{ left: starts[k], width: widths[k] }}
                      onClick={() => void choose({ row: index, column: k })}
                      onDoubleClick={() => void edit({ row: index, column: k })}
                      onContextMenu={(event) => openMenu(event, { row: index, column: k })}
                    >
                      {editing?.row === index && editing.column === k ? <InlineField className="cell-field" label={t("Value")} value={editing.start} onDone={(text) => void edited(text)} /> : cell?.text}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {info && !count ? <p className="pane-empty">No row fits these filters.</p> : null}
      {filtering ? (
        <p className="table-facts">Words, =exactly, !=anything else, !without, &gt;10, &lt;=2026-01-01, = for empty</p>
      ) : info && filled >= 0 ? (
        <ColumnFacts stamp={stamp} list={place} column={filled} name={info.columns[filled]?.key || t("value")} />
      ) : (
        <p className="table-facts">Choose a cell to see the totals of its column. Double-click it to change it.</p>
      )}
      {info?.cut ? <p className="table-facts">{t("Only the first {count} columns are shown. A CSV file has all of them.", { count: numberLabel(info.columns.length) })}</p> : null}
      <Menu ref={menu} label="More for this value">
        <ValueItems from="table" />
      </Menu>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ChevronUp, Copy, Loader2, Route, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { engine } from "@/lib/json/client";
import { toDotPath, toJsonPath } from "@/lib/json/paths";
import type { TreeRow, TreeState } from "@/lib/json/types";
import { cn } from "@/lib/utils";
import { copyText } from "./io";
import { useVirtual } from "./use-virtual";
import { useLocale } from "@/use-locale";
import { t } from "@/i18n";
import { containerLabel, numberLabel } from "./messages";

const ROW = 26;
const BLOCK = 30;

const BADGE: Record<TreeRow["t"], { label: string; cls: string }> = {
  object: { label: "obj", cls: "bg-type-object" },
  array: { label: "arr", cls: "bg-type-array" },
  string: { label: "str", cls: "bg-type-string" },
  number: { label: "num", cls: "bg-type-number" },
  boolean: { label: "bool", cls: "bg-type-boolean" },
  null: { label: "null", cls: "bg-type-null" },
  more: { label: "…", cls: "bg-muted-foreground" },
};

const VALUE: Record<TreeRow["t"], string> = {
  object: "text-muted-foreground",
  array: "text-muted-foreground",
  string: "text-syn-string",
  number: "text-syn-number",
  boolean: "text-syn-bool",
  null: "text-syn-null",
  more: "text-muted-foreground",
};

interface TreeViewProps {
  tree: TreeState;
  onTree: (state: TreeState) => void;
  /** Increments every time a new document has been parsed. */
  docVersion: number;
}

export function TreeView({ tree, onTree, docVersion }: TreeViewProps) {
  useLocale();
  const { containerRef, onScroll, scrollToIndex, start, end, totalHeight } = useVirtual(tree.rowCount, ROW);
  const [data, setData] = useState<{ start: number; rows: TreeRow[] }>({ start: 0, rows: [] });
  // The selection is tied to the document it was made in, so it clears itself when the text changes.
  const [selection, setSelection] = useState<{ row: TreeRow; doc: number } | null>(null);
  const selected = selection && selection.doc === docVersion ? selection.row : null;
  // Keyboard actions are queued and read the selection from this ref, so fast key repeats never act on a stale row.
  const cursor = useRef<{ row: TreeRow; doc: number } | null>(null);
  const keyQueue = useRef<Promise<void>>(Promise.resolve());
  const setSelected = useCallback(
    (row: TreeRow | null) => {
      cursor.current = row ? { row, doc: docVersion } : null;
      setSelection(cursor.current);
    },
    [docVersion],
  );
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ count: number; capped: boolean; current: number } | null>(null);
  const [searching, setSearching] = useState(false);
  const pendingScroll = useRef<{ index: number; version: number } | null>(null);

  // Fetch the rows around the viewport, in blocks so small scrolls do not refetch.
  const from = Math.max(0, Math.floor(start / BLOCK) * BLOCK - BLOCK);
  const to = Math.min(tree.rowCount, Math.ceil(end / BLOCK) * BLOCK + BLOCK);
  useEffect(() => {
    if (to <= from) return;
    let cancelled = false;
    engine()
      .call("rows", { start: from, end: to })
      .then((res) => {
        if (!cancelled) setData({ start: from, rows: res.rows });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [from, to, tree.version]);

  // Scroll after the new row count has rendered, otherwise the target may be past the old height.
  useEffect(() => {
    // Effects from an older render can run late, so wait for the render that has the revealed rows.
    const pending = pendingScroll.current;
    if (pending && tree.version >= pending.version) {
      scrollToIndex(pending.index, "center");
      pendingScroll.current = null;
    }
  }, [tree.version, scrollToIndex]);

  const selectIndex = useCallback(
    async (index: number, align: "nearest" | "center" = "nearest") => {
      // The worker clamps the range, so asking past the end returns the last row.
      const res = await engine().call("rows", { start: Math.max(index, 0), end: Math.max(index, 0) + 1 });
      const row = res.rows[0];
      if (row) {
        setSelected(row);
        scrollToIndex(row.i, align);
      }
    },
    [scrollToIndex, setSelected],
  );

  const toggle = useCallback(
    async (row: TreeRow) => {
      if (row.t !== "object" && row.t !== "array") return;
      if (row.n === 0) return;
      const state = await engine().call("toggle", { index: row.i });
      setSelected({ ...row, e: !row.e });
      onTree(state);
    },
    [onTree, setSelected],
  );

  const bulk = useCallback(
    async (depth: number | "all") => {
      const state = depth === "all" ? await engine().call("expandAll", null) : await engine().call("expandDepth", { depth });
      setSelected(null);
      onTree(state);
      if (state.truncated) {
        toast.info("The tree is limited to 600,000 visible rows, so some branches were left closed. Open them individually.");
      }
    },
    [onTree, setSelected],
  );

  // ----- search -----
  const reveal = useCallback(
    async (match: number, count: number, capped: boolean) => {
      const res = await engine().call("reveal", { match });
      pendingScroll.current = { index: res.index, version: res.tree.version };
      onTree(res.tree);
      setFound({ count, capped, current: match });
      const rows = await engine().call("rows", { start: res.index, end: res.index + 1 });
      if (rows.rows[0]) setSelected(rows.rows[0]);
    },
    [onTree, setSelected],
  );

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        if (query.trim() !== "") setSearching(true);
        try {
          const res = await engine().call("search", { query });
          if (cancelled) return;
          onTree(res.tree);
          if (query.trim() === "") setFound(null);
          else if (res.count === 0) setFound({ count: 0, capped: false, current: -1 });
          else await reveal(0, res.count, res.capped);
        } catch {
          // The engine reports its own failures through the document status.
        } finally {
          if (!cancelled) setSearching(false);
        }
      },
      query ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // Re-run when a new document arrives so matches always describe the current text.
  }, [query, docVersion, onTree, reveal]);

  const step = (delta: number) => {
    if (!found || found.count === 0) return;
    const next = (found.current + delta + found.count) % found.count;
    void reveal(next, found.count, found.capped);
  };

  // ----- copy -----
  const copyValue = async (row: TreeRow) => {
    const res = await engine().call("valueAt", { path: row.path });
    void copyText(res.text, "Value copied");
  };

  // ----- keyboard -----
  const act = async (key: string) => {
    const row = cursor.current && cursor.current.doc === docVersion ? cursor.current.row : null;
    const index = row?.i ?? -1;
    const openable = row !== null && (row.t === "object" || row.t === "array") && row.n > 0;
    switch (key) {
      case "ArrowDown":
        return selectIndex(index + 1);
      case "ArrowUp":
        return selectIndex(index - 1);
      case "Home":
        return selectIndex(0);
      case "End":
        return selectIndex(Number.MAX_SAFE_INTEGER);
      case "PageDown":
        return selectIndex(index + 15);
      case "PageUp":
        return selectIndex(index - 15);
      case "ArrowRight":
        if (row && openable && !row.e) return toggle(row);
        if (row && openable) return selectIndex(index + 1);
        return;
      case "ArrowLeft":
        if (row && openable && row.e) return toggle(row);
        if (row) return selectIndex((await engine().call("parentOf", { index: row.i })).index);
        return;
      case "Enter":
      case " ":
        if (row) return toggle(row);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (tree.rowCount === 0 || event.altKey) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      if (selected && !window.getSelection()?.toString()) {
        event.preventDefault();
        void copyValue(selected);
      }
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "PageDown", "PageUp", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    const key = event.key;
    keyQueue.current = keyQueue.current.then(() => act(key)).catch(() => undefined);
  };

  const visible: (TreeRow | null)[] = [];
  for (let i = start; i < end; i++) {
    const row = data.rows[i - data.start];
    visible.push(row && row.i === i ? row : null);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b px-2 py-1.5">
        <div className="flex min-w-48 flex-1 items-center gap-1 rounded-lg border bg-background px-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <Search className="pointer-events-none mx-1 size-3.5 shrink-0 text-muted-foreground" />
          <input
            dir="auto"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              }
            }}
            placeholder="Search keys and values"
            aria-label="Search keys and values"
            className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          <div className="flex max-w-[75%] items-center gap-0.5">
            {searching ? <Loader2 className="mr-1 size-3.5 animate-spin text-muted-foreground" /> : null}
            {found ? (
              <span dir="auto" className="tabular me-1 truncate text-xs text-muted-foreground" aria-live="polite">
                {found.count === 0 ? "No matches" : `${numberLabel(found.current + 1)} / ${numberLabel(found.count)}${found.capped ? "+" : ""}`}
              </span>
            ) : null}
            {found && found.count > 0 ? (
              <>
                <Button variant="ghost" size="icon-xs" aria-label="Previous match" onClick={() => step(-1)}>
                  <ChevronUp />
                </Button>
                <Button variant="ghost" size="icon-xs" aria-label="Next match" onClick={() => step(1)}>
                  <ChevronDown />
                </Button>
              </>
            ) : null}
            {query ? (
              <Button variant="ghost" size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")}>
                <X />
              </Button>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Expand all" onClick={() => void bulk("all")}>
                <ChevronsUpDown />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Expand all</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Collapse all" onClick={() => void bulk(1)}>
                <ChevronsDownUp />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Collapse all</TooltipContent>
          </Tooltip>
          <Select value="" onValueChange={(v) => void bulk(Number(v))}>
            <SelectTrigger size="sm" className="min-w-[104px]" aria-label="Expand to depth">
              <SelectValue placeholder="Depth" />
            </SelectTrigger>
            <SelectContent align="end">
              {[1, 2, 3, 4, 5, 6].map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {d === 1 ? "1 level" : `${d} levels`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div
        ref={containerRef}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        role="tree"
        dir="ltr"
        tabIndex={0}
        aria-label="JSON tree"
        aria-activedescendant={selected ? `tree-row-${selected.i}` : undefined}
        className="relative min-h-0 flex-1 overflow-auto font-mono text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <div style={{ height: totalHeight + 20, minWidth: "100%", width: "max-content" }} className="relative">
          {visible.map((row, offset) => {
            const i = start + offset;
            const top = i * ROW;
            if (!row) {
              return (
                <div key={i} style={{ top, height: ROW }} className="absolute inset-x-0 flex items-center px-3">
                  <span className="h-2.5 w-40 rounded bg-muted" />
                </div>
              );
            }
            const container = row.t === "object" || row.t === "array";
            const isSelected = selected?.i === row.i;
            const badge = BADGE[row.t];
            return (
              <div
                key={i}
                id={`tree-row-${row.i}`}
                role="treeitem"
                aria-level={row.d + 1}
                aria-expanded={container && row.n > 0 ? row.e : undefined}
                aria-selected={isSelected}
                onClick={() => setSelected(row)}
                onDoubleClick={() => void toggle(row)}
                style={{ top, height: ROW, paddingLeft: 8 + row.d * 16 }}
                className={cn(
                  "absolute inset-x-0 flex cursor-default items-center gap-1.5 pr-3 whitespace-nowrap",
                  isSelected ? "bg-brand-soft" : row.m ? "bg-diff-mod/15" : "hover:bg-muted/60",
                )}
              >
                {container && row.n > 0 ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={row.e ? "Collapse" : "Expand"}
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggle(row);
                    }}
                    className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                  >
                    {row.e ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  </button>
                ) : (
                  <span className="size-4 shrink-0" />
                )}
                {row.t === "more" ? (
                  <span translate="no" dir="auto" className="text-muted-foreground italic">… {t("{count} more not shown (row limit reached)", { count: numberLabel(row.n) })}</span>
                ) : (
                  <>
                    {row.k === null ? (
                      <span className="text-muted-foreground">root</span>
                    ) : typeof row.k === "number" ? (
                      <span translate="no" className="tabular text-muted-foreground">{row.k}</span>
                    ) : (
                      <span translate="no" className="text-syn-key">{row.k}</span>
                    )}
                    <span className={cn("rounded px-1 font-sans text-[10px] leading-4 font-medium text-white", badge.cls)}>{badge.label}</span>
                    {container ? (
                      <>
                        <span translate="no" dir="auto" className="font-sans text-xs text-muted-foreground">
                          {containerLabel(row.n, row.t === "array")}
                        </span>
                        {!row.e && row.s ? <span translate="no" className="text-muted-foreground/70">{row.t === "array" ? `[${row.s}]` : `{ ${row.s} }`}</span> : null}
                      </>
                    ) : (
                      <span translate="no" className={VALUE[row.t]}>{row.s}</span>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-t bg-muted/30 px-2 py-1.5 text-xs">
        {selected && selected.t !== "more" ? (
          <>
            <Route className="size-3.5 shrink-0 text-muted-foreground" />
            <code dir="ltr" className="min-w-20 flex-1 truncate font-mono text-[12px]" title={toJsonPath(selected.path)}>
              {toJsonPath(selected.path)}
            </code>
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="outline" size="xs" onClick={() => void copyValue(selected)}>
                <Copy /> Value
              </Button>
              <Button variant="outline" size="xs" onClick={() => void copyText(toDotPath(selected.path), "Path copied")}>
                <Copy /> Path
              </Button>
              <Button variant="outline" size="xs" onClick={() => void copyText(toJsonPath(selected.path), "JSONPath copied")}>
                <Copy /> JSONPath
              </Button>
            </div>
          </>
        ) : (
          <span className="text-muted-foreground">Click a node to copy its value or path. Double-click or use the arrow keys to expand.</span>
        )}
      </div>
    </div>
  );
}

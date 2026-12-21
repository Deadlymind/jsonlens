"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeftRight, ChevronDown, ChevronUp, Equal, FolderOpen, Loader2, PanelTopClose, PanelTopOpen, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { engine } from "@/lib/json/client";
import type { DiffRow } from "@/lib/json/diff";
import { diffSample } from "@/lib/json/samples";
import type { DiffResponse } from "@/lib/json/types";
import { cn } from "@/lib/utils";
import { CodeEditor } from "./code-editor";
import { pickFile, readFileText } from "./io";
import { useVirtual } from "./use-virtual";
import { useSampleText, type DocumentInput } from "./sample-text";
import { t } from "@/i18n";
import { countLabel, diagnostic, diffText, locationLabel, numberLabel } from "./messages";

const ROW = 22;

interface DiffPanelProps {
  /** Start with the sample documents loaded. */
  withSample: boolean;
}

export function DiffPanel({ withSample }: DiffPanelProps) {
  const [original, setLeft] = useState<DocumentInput>(withSample ? { seed: diffSample.left } : "");
  const [changed, setRight] = useState<DocumentInput>(withSample ? { seed: diffSample.right } : "");
  const left = useSampleText(original);
  const right = useSampleText(changed);
  const [expandSame, setExpandSame] = useState(false);
  const [inputsOpen, setInputsOpen] = useState(true);
  const [response, setResponse] = useState<DiffResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState(-1);

  const ready = left.trim() !== "" && right.trim() !== "";

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!ready) {
        setResponse(null);
        setBusy(false);
        return;
      }
      setBusy(true);
      engine()
        .call("diff", { left, right, options: { expandSame } })
        .then((res) => {
          if (cancelled) return;
          setResponse(res);
          setCurrent(-1);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [left, right, expandSame, ready]);

  const result = response?.ok ? response.result : null;
  const rows = result?.rows ?? [];
  const { containerRef, onScroll, scrollToIndex, start, end, totalHeight } = useVirtual(rows.length, ROW);

  const go = (delta: number) => {
    if (!result || result.changes.length === 0) return;
    const next = (current + delta + result.changes.length) % result.changes.length;
    setCurrent(next);
    scrollToIndex(result.changes[next].row, "center");
  };

  const open = async (side: "left" | "right") => {
    const file = await pickFile(".json,.jsonc,.geojson,.txt,application/json,text/plain");
    if (!file) return;
    const content = await readFileText(file);
    if (content === null) return;
    if (side === "left") setLeft(content);
    else setRight(content);
  };

  const total = result ? result.added + result.removed + result.changed : 0;
  const active = result && current >= 0 ? result.changes[current] : null;

  const side = (which: "left" | "right") => {
    const value = which === "left" ? left : right;
    const set = which === "left" ? setLeft : setRight;
    const error = response && !response.ok && response.side === which ? response.error : null;
    return (
      <div className={cn("flex min-h-0 min-w-0 flex-col", which === "left" && "border-b md:border-r md:border-b-0")}>
        <div className="flex items-center gap-2 border-b px-3 py-1 text-xs">
          <span className={cn("size-2 shrink-0 rounded-full", which === "left" ? "bg-diff-del" : "bg-diff-add")} />
          <span className="font-medium">{which === "left" ? "Original" : "Changed"}</span>
          {error ? (
            <span className="flex min-w-0 items-center gap-1 text-destructive" role="alert">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span translate="no" dir="auto" className="truncate" title={diagnostic(error.message)}>
                {locationLabel(error.line, error.column)}: {diagnostic(error.message)}
              </span>
            </span>
          ) : null}
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => void open(which)}>
            <FolderOpen /> Open
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Clear ${which === "left" ? "original" : "changed"} document`}
            disabled={value === ""}
            onClick={() => set("")}
          >
            <Trash2 />
          </Button>
        </div>
        <div className="relative h-44 md:h-[32vh]">
          <CodeEditor
            value={value}
            onChange={set}
            language="json"
            errorOffset={error ? error.offset : null}
            placeholder={which === "left" ? "Paste the original JSON" : "Paste the changed JSON"}
            ariaLabel={which === "left" ? "Original JSON" : "Changed JSON"}
            className="absolute inset-0"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5 border-b px-2 py-1.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setLeft({ seed: diffSample.left });
            setRight({ seed: diffSample.right });
          }}
        >
          <Sparkles /> Sample
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={left === "" && right === ""}
          onClick={() => {
            setLeft(changed);
            setRight(original);
          }}
        >
          <ArrowLeftRight /> Swap
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setInputsOpen((v) => !v)} aria-expanded={inputsOpen}>
          {inputsOpen ? <PanelTopClose /> : <PanelTopOpen />} {inputsOpen ? "Hide inputs" : "Show inputs"}
        </Button>
        <div className="ml-auto flex items-center gap-2 pr-1">
          <Switch id="diff-expand" checked={expandSame} onCheckedChange={setExpandSame} />
          <Label htmlFor="diff-expand" className="text-xs font-normal text-muted-foreground">
            Show unchanged in full
          </Label>
        </div>
      </div>

      <div dir="ltr" className={cn("grid shrink-0 border-b md:grid-cols-2", !inputsOpen && "hidden")}>
        {side("left")}
        {side("right")}
      </div>

      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/30 px-3 py-1.5 text-xs" aria-live="polite">
        {busy ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Comparing…
          </span>
        ) : result ? (
          total === 0 ? (
            <span className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <Equal className="size-3.5" /> The documents are identical (ignoring key order and whitespace)
            </span>
          ) : (
            <>
              <span translate="no" className="font-medium">
                {countLabel(total, "{count} difference", "{count} differences")}
              </span>
              <Chip className="bg-diff-add/20" label={countLabel(result.added, "{count} added", "{count} added")} />
              <Chip className="bg-diff-del/20" label={countLabel(result.removed, "{count} removed", "{count} removed")} />
              <Chip className="bg-diff-mod/25" label={countLabel(result.changed, "{count} changed", "{count} changed")} />
              {result.truncated ? <span className="text-muted-foreground">Display shortened: too many rows to list</span> : null}
              <div className="ml-auto flex min-w-0 items-center gap-1">
                {active ? (
                  <code dir="ltr" className="min-w-0 truncate font-mono text-[11px] text-muted-foreground" title={active.path}>
                    {numberLabel(current + 1)} / {numberLabel(result.changes.length)} · {active.path}
                  </code>
                ) : null}
                <Button variant="outline" size="xs" onClick={() => go(-1)}>
                  <ChevronUp /> Previous
                </Button>
                <Button variant="outline" size="xs" onClick={() => go(1)}>
                  <ChevronDown /> Next
                </Button>
              </div>
            </>
          )
        ) : response && !response.ok ? (
          <span className="flex items-center gap-1.5 font-medium text-destructive">
            <AlertTriangle className="size-3.5" /> {response.side === "left" ? "The original document is not valid JSON" : "The changed document is not valid JSON"}
          </span>
        ) : (
          <span className="text-muted-foreground">Paste a document on each side to compare them. Key order and whitespace are ignored.</span>
        )}
      </div>

      {result ? (
        <div
          ref={containerRef}
          onScroll={onScroll}
          tabIndex={0}
          role="table"
          dir="ltr"
          aria-label="Differences, original on the left and changed on the right"
          aria-rowcount={rows.length}
          className="relative min-h-64 flex-1 overflow-auto font-mono text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <div style={{ height: totalHeight }} className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-border" />
            {rows.slice(start, end).map((row, offset) => {
              const i = start + offset;
              const focused = active?.row === i;
              return (
                <div
                  key={i}
                  role="row"
                  style={{ top: i * ROW, height: ROW }}
                  className={cn("absolute inset-x-0 grid grid-cols-2", focused && "ring-1 ring-brand ring-inset")}
                >
                  <Cell row={row} side="l" />
                  <Cell row={row} side="r" />
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex min-h-24 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
          <ArrowLeftRight className="size-6 text-muted-foreground" />
          <p className="max-w-md text-sm text-muted-foreground">
            The comparison is structural: properties are matched by name and array items by position, then reported as added, removed or changed.
          </p>
        </div>
      )}
    </div>
  );
}

function Chip({ label, className }: { label: string; className: string }) {
  return <span translate="no" className={cn("tabular rounded-full px-2 py-0.5 font-medium", className)}>{label}</span>;
}

const MARK: Record<DiffRow["kind"], string> = { same: "", added: "+", removed: "−", changed: "~" };
const CHANGE_LABEL = { added: "Added value", removed: "Removed value", changed: "Changed value" };

function Cell({ row, side }: { row: DiffRow; side: "l" | "r" }) {
  const text = diffText(side === "l" ? row.l : row.r);
  const empty = text === null;
  const tone =
    row.kind === "same"
      ? ""
      : empty
        ? "bg-muted/50"
        : row.kind === "added"
          ? "bg-diff-add/15"
          : row.kind === "removed"
            ? "bg-diff-del/15"
            : "bg-diff-mod/20";
  return (
    <div role="cell" className={cn("flex min-w-0 items-center", tone)}>
      <span className="w-6 shrink-0 text-center text-muted-foreground select-none" aria-hidden="true">
        {empty ? "" : MARK[row.kind]}
      </span>
      {empty ? null : (
        <span className="truncate whitespace-pre" style={{ paddingLeft: row.d * 14 }} translate="no" title={text.length > 60 ? text.trim() : undefined}>
          {row.kind !== "same" ? <span className="sr-only">{t(CHANGE_LABEL[row.kind])}: </span> : null}
          {text}
        </span>
      )}
    </div>
  );
}

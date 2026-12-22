"use client";

import { useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  ArrowDownAZ,
  Braces,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileUp,
  FolderOpen,
  Info,
  Loader2,
  Minimize2,
  MoreHorizontal,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { engine } from "@/lib/json/client";
import type { SourceFormat } from "@/lib/json/convert";
import { samples } from "@/lib/json/samples";
import type { Indent } from "@/lib/json/transform";
import { t } from "@/i18n";
import { useLocale } from "@/use-locale";
import { countLabel, diagnostic, locationLabel, numberLabel, sizeLabel } from "./messages";
import type { TransformOp } from "@/lib/json/types";
import { cn } from "@/lib/utils";
import { CodeEditor, type CodeEditorHandle } from "./code-editor";
import { copyText, downloadText, KEYS, notice, pickFile, readFileText, storage } from "./io";
import { QueryPanel } from "./query-panel";
import { TreeView } from "./tree-view";
import type { DocumentState } from "./use-document";

/** Above this size the editor shows a read-only preview instead of the whole text. */
const EDITOR_LIMIT = 5_000_000;
const PREVIEW_CHARS = 200_000;

const INDENT_LABEL: Record<Exclude<Indent, "min">, string> = { "2": "2 spaces", "4": "4 spaces", tab: "Tabs" };

type Pane = "editor" | "tree" | "query";

interface InspectPanelProps {
  doc: DocumentState;
  indent: Exclude<Indent, "min">;
  onIndent: (indent: Exclude<Indent, "min">) => void;
  /** A YAML or CSV file was opened here: hand it to the Convert tab. */
  onOpenInConvert: (text: string, from: SourceFormat) => void;
}

export function InspectPanel({ doc, indent, onIndent, onOpenInConvert }: InspectPanelProps) {
  useLocale();
  const { text, setText, flush, status, busy, tree, setTree, docVersion } = doc;
  const [pane, setPane] = useState<Pane>("editor");
  const [wrap, setWrap] = useState(false);
  const [fileName, setFileName] = useState("document.json");
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState(false);
  const editorRef = useRef<CodeEditorHandle>(null);
  const dragDepth = useRef(0);

  const large = text.length > EDITOR_LIMIT;
  const shown = large ? text.slice(0, PREVIEW_CHARS) : text;
  const valid = status.phase === "valid";
  const error = status.phase === "invalid" ? status.error : null;
  const errorVisible = error && (!large || error.offset < PREVIEW_CHARS);

  const transform = async (op: TransformOp, done: string) => {
    if (text.trim() === "") {
      toast.info("Paste or open a document first.");
      return;
    }
    setWorking(true);
    try {
      flush();
      const res = await engine().call("transform", { op, indent });
      if (!res.ok) {
        const detail = res.error;
        toast.error(notice(() => {
          const where = "line" in detail ? ` (${locationLabel(detail.line, detail.column)})` : "";
          const error = diagnostic(detail.message) + where;
          return op === "repair" ? t("Could not repair this document: {error}", { error }) : error;
        }));
        return;
      }
      setText(res.text, true);
      // Repair emits one strict JSON value, even for a stream of records.
      if (op === "repair") setFileName((name) => name.replace(/\.(?:jsonc|json5|ndjson)$/i, ".json"));
      const changes = res.fixes;
      toast.success(notice((lang) => {
        const fixes = changes?.map((key) => t(key));
        const list = fixes && (lang === "en" ? fixes.join(", ") : new Intl.ListFormat(lang).format(fixes));
        return list ? `${t(done)}: ${list}` : t(done);
      }));
    } catch (err) {
      toast.error(notice(() => diagnostic(err instanceof Error ? err.message : "Something went wrong.")));
    } finally {
      setWorking(false);
    }
  };

  const openFile = async (file: File | null) => {
    if (!file) return;
    const content = await readFileText(file);
    if (content === null) return;
    const { name, size } = file;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "yaml" || ext === "yml" || ext === "csv" || ext === "tsv") {
      onOpenInConvert(content, ext === "csv" || ext === "tsv" ? "csv" : "yaml");
      toast.info(notice(() => t("{name} opened in Convert.", { name })));
      return;
    }
    setFileName(/\.[a-z0-9]+$/i.test(file.name) ? file.name : `${file.name}.json`);
    setText(content, true);
    toast.success(notice(() => t("Opened {name} ({size})", { name, size: sizeLabel(size) })));
  };

  const loadSample = async (id: string) => {
    if (id === "large") {
      setWorking(true);
      try {
        const res = await engine().call("sample", { megabytes: 25 });
        setFileName("events-large.json");
        setText({ seed: res.text }, true);
        toast.success("Generated a 25 MB sample on your device.");
      } catch (err) {
        toast.error(notice(() => diagnostic(err instanceof Error ? err.message : "Something went wrong.")));
      } finally {
        setWorking(false);
      }
      return;
    }
    const sample = samples.find((s) => s.id === id);
    if (!sample) return;
    setFileName(`${sample.id}.json`);
    setText({ seed: sample.text }, true);
  };

  const clear = () => {
    setText("", true);
    setFileName("document.json");
    storage.remove(KEYS.doc);
    toast.success("Cleared. The saved copy on this device was removed too.");
  };

  const onDrop = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    // Handled on the way down, so the editor does not also paste the file's text into the document.
    event.stopPropagation();
    dragDepth.current = 0;
    setDragging(false);
    void openFile(event.dataTransfer.files?.[0] ?? null);
  };

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col lg:flex-row"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDropCapture={onDrop}
    >
      {/* Pane switcher: three panes on small screens, the right-hand tabs on large ones. */}
      <div className="flex items-center gap-1 border-b bg-muted/30 px-2 py-1.5 lg:hidden" role="tablist" aria-label="Panes">
        {(["editor", "tree", "query"] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={pane === p}
            onClick={() => setPane(p)}
            className={cn(
              "rounded-md px-3 py-1 text-sm font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring",
              pane === p ? "bg-background shadow-sm" : "text-muted-foreground",
            )}
          >
            {p}
          </button>
        ))}
      </div>

      {/* Editor pane */}
      <section
        aria-label="Editor"
        className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex lg:basis-1/2 lg:border-r", pane === "editor" ? "flex" : "hidden")}
      >
        <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 border-b px-2 py-1.5" role="toolbar" aria-label="Document tools">
          <Button variant="ghost" size="sm" onClick={() => void pickFile(".json,.jsonc,.json5,.geojson,.ndjson,.txt,.yaml,.yml,.csv,application/json,text/plain").then(openFile)}>
            <FolderOpen /> Open
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <Sparkles /> Samples <ChevronDown className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {samples.map((s) => (
                <DropdownMenuItem key={s.id} onSelect={() => void loadSample(s.id)} className="flex-col items-start gap-0">
                  <span>{s.label}</span>
                  <span className="text-xs text-muted-foreground">{s.description}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void loadSample("large")} className="flex-col items-start gap-0">
                <span>Large file (25 MB)</span>
                <span className="text-xs text-muted-foreground">Generated on your device to test big documents</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="mx-1 h-5 w-px shrink-0 bg-border" />
          <div className="flex shrink-0 items-center">
            <Button variant="ghost" size="sm" className="rounded-r-none" onClick={() => void transform("format", "Formatted")}>
              <Braces /> Format
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="rounded-l-none px-1.5 text-muted-foreground" aria-label={`Indentation: ${INDENT_LABEL[indent]}`}>
                  <span className="text-xs">{INDENT_LABEL[indent]}</span> <ChevronDown className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-40">
                <DropdownMenuLabel>Indentation</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={indent} onValueChange={(v) => onIndent(v as Exclude<Indent, "min">)}>
                  <DropdownMenuRadioItem value="2">2 spaces</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="4">4 spaces</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="tab">Tabs</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void transform("minify", "Minified")}>
            <Minimize2 /> Minify
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void transform("sort", "Keys sorted")}>
            <ArrowDownAZ /> Sort keys
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="More tools">
                <MoreHorizontal /> More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuItem onSelect={() => void transform("repair", "Repaired")}>
                <Wrench /> Try to repair
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void transform("escape", "Escaped as a JSON string")}>Escape as a JSON string</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void transform("unescape", "Unescaped")}>Unescape a JSON string</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={wrap} onCheckedChange={(v) => setWrap(v === true)}>
                Wrap long lines
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="mx-1 h-5 w-px shrink-0 bg-border" />
          <Button variant="ghost" size="sm" disabled={text === ""} onClick={() => void copyText(text, "Document copied")}>
            <Copy /> Copy
          </Button>
          <Button variant="ghost" size="sm" disabled={text === ""} onClick={() => downloadText(text, fileName)}>
            <Download /> Download
          </Button>
          <Button variant="ghost" size="sm" disabled={text === ""} onClick={clear}>
            <Trash2 /> Clear
          </Button>
        </div>

        {error ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-destructive/20 bg-destructive/8 px-3 py-2 text-sm" role="alert">
            <AlertTriangle className="size-4 shrink-0 text-destructive" />
            <button
              type="button"
              className="font-medium text-destructive underline-offset-2 hover:underline"
              onClick={() => {
                if (errorVisible) editorRef.current?.focusAt(error.offset);
              }}
            >
              <span translate="no">{locationLabel(error.line, error.column)}</span>
            </button>
            <span translate="no" className="min-w-0 flex-1 break-words text-foreground/80">{diagnostic(error.message)}</span>
            <Button size="sm" className="bg-brand text-brand-foreground hover:bg-brand/90" onClick={() => void transform("repair", "Repaired")}>
              <Wrench /> Try to repair
            </Button>
          </div>
        ) : null}
        {large ? (
          <div className="flex items-start gap-2 border-b bg-brand-soft/60 px-3 py-2 text-xs">
            <Info className="mt-0.5 size-3.5 shrink-0 text-brand" />
            <span translate="no">
              {t("Large document ({size}): the editor shows a read-only preview of the first 200 KB. The tree, search, queries, Format, Minify, Copy and Download use the whole document.", {
                size: sizeLabel(status.phase === "valid" || status.phase === "invalid" ? status.bytes : text.length),
              })}
            </span>
          </div>
        ) : null}

        <div className="relative min-h-0 flex-1">
          <CodeEditor
            ref={editorRef}
            value={shown}
            onChange={large ? undefined : (v) => setText(v)}
            language="json"
            readOnly={large}
            wrap={wrap}
            errorOffset={errorVisible ? error.offset : null}
            placeholder={t("Paste JSON here, type it, or drop a file anywhere on this page.") + "\n\n" + JSON.stringify({ hello: t("world") }, null, 2)}
            ariaLabel="JSON document"
            className="absolute inset-0"
          />
        </div>

        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 border-t bg-muted/30 px-3 py-1 text-xs" aria-live="polite">
          {busy || working ? (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Working…
            </span>
          ) : status.phase === "valid" ? (
            <span className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-3.5" /> Valid JSON
            </span>
          ) : status.phase === "invalid" ? (
            <span className="flex items-center gap-1.5 font-medium text-destructive">
              <AlertTriangle className="size-3.5" /> Invalid JSON
            </span>
          ) : status.phase === "failed" ? (
            <span className="flex items-center gap-1.5 font-medium text-destructive">
              <AlertTriangle className="size-3.5" /> {diagnostic(status.message)}
            </span>
          ) : (
            <span className="text-muted-foreground">Waiting for a document</span>
          )}
          <span translate="no" className="tabular ms-auto flex flex-wrap items-center gap-x-3 text-muted-foreground">
            {status.phase === "valid" || status.phase === "invalid" ? <span>{sizeLabel(status.bytes)}</span> : null}
            {status.phase === "valid" ? (
              <>
                <span>{countLabel(status.stats.nodes, "{count} node", "{count} nodes")}</span>
                <span>{t("depth {depth}", { depth: numberLabel(status.stats.depth) })}</span>
                <span>{t("parsed in {time} ms", { time: numberLabel(status.ms) })}</span>
              </>
            ) : null}
          </span>
        </div>
      </section>

      {/* Tree and query pane */}
      <section
        aria-label="Tree and query"
        className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex lg:basis-1/2", pane === "editor" ? "hidden" : "flex")}
      >
        <div className="hidden items-center gap-1 border-b bg-muted/30 px-2 py-1.5 lg:flex" role="tablist" aria-label="Views">
          {(["tree", "query"] as const).map((p) => {
            const active = p === "query" ? pane === "query" : pane !== "query";
            return (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPane(p)}
                className={cn(
                  "rounded-md px-3 py-1 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p === "tree" ? "Tree" : "Query"}
              </button>
            );
          })}
        </div>
        <div className={cn("min-h-0 flex-1 flex-col", pane === "query" ? "hidden" : "flex")}>
          {valid ? (
            <TreeView tree={tree} onTree={setTree} docVersion={docVersion} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              {status.phase === "invalid" ? (
                <>
                  <AlertTriangle className="size-6 text-destructive" />
                  <div className="font-medium">This document is not valid JSON yet</div>
                  <p translate="no" className="max-w-sm text-sm break-words text-muted-foreground">
                    {locationLabel(status.error.line, status.error.column)}: {diagnostic(status.error.message)}
                  </p>
                  <Button className="bg-brand text-brand-foreground hover:bg-brand/90" onClick={() => void transform("repair", "Repaired")}>
                    <Wrench /> Try to repair
                  </Button>
                </>
              ) : busy ? (
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              ) : (
                <>
                  <FileUp className="size-6 text-muted-foreground" />
                  <div className="font-medium">The tree appears here</div>
                  <p className="max-w-sm text-sm text-muted-foreground">Paste JSON in the editor, open a file, or load a sample to explore it.</p>
                  <Button variant="outline" onClick={() => void loadSample("order")}>
                    <Sparkles /> Load a sample
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
        <div className={cn("min-h-0 flex-1 flex-col", pane === "query" ? "flex" : "hidden")}>
          <QueryPanel docVersion={docVersion} valid={valid} />
        </div>
      </section>

      {dragging ? (
        <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-brand bg-background/85 backdrop-blur-sm">
          <div className="flex items-center gap-2 text-lg font-medium">
            <FileUp className="size-5 text-brand" /> Drop a JSON file to open it
          </div>
        </div>
      ) : null}
    </div>
  );
}

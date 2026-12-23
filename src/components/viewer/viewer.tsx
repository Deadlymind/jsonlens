"use client";
import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { REST } from "@/components/home/sheets";
import { t } from "@/i18n";
import { copy, edited, useCommands, type Command } from "@/kit";
import { attempt } from "@/lib/attempt";
import { JsonDocument } from "@/lib/document";
import type { Fix } from "@/lib/json/mend";
import type { Zoom } from "@/lib/json/session";
import { setPreferences } from "@/lib/preferences";
import { ferry } from "@/lib/samples";
import { stem } from "@/lib/files";
import { useClose } from "@/lib/use-close";
import { useDocument, usePreferences } from "@/lib/use-document";
import { useLocale } from "@/use-locale";
import { layOut, redo, undo } from "./actions";
import { DeskProvider, type Desk, type Tool, type ValueRequest } from "./desk";
import { ConvertExport, DocumentExport, PatchExport, SchemaExport, TableExport, saveConverted, saveDocument, savePatch, saveSchema, saveTable } from "./export-menu";
import { FaultBar, Mended } from "./faults";
import { Find } from "./find";
import { Inspect, type View } from "./inspect";
import { OpenMenu } from "./open-menu";
import type { PaneName } from "./pane";
import { PathBar } from "./path-bar";
import { StatusBar } from "./status-bar";
import { TOOLS, ToolRow } from "./tool-row";
import { faultLines, useCheck, useOwnSchema } from "./use-check";
import { useComparison } from "./use-comparison";
import { useConversion } from "./use-conversion";
import { useDrafts } from "./use-drafts";
import { addressBrings, sampleComparison, useOpening } from "./use-opening";
import { useTable } from "./use-table";
import { ValueDialog } from "./value-dialog";
import { useValueCommands } from "./value-menu";
import { newChecking, newComparison, newConversion, newTableView, outputName, type Checking, type Comparison, type Conversion, type TableView } from "./work";

const Wait = () => <p className="pane-empty">Working…</p>;
const TableTool = dynamic(() => import("./table-tool").then((part) => part.TableTool), { ssr: false, loading: Wait });
const CompareTool = dynamic(() => import("./compare-tool").then((part) => part.CompareTool), { ssr: false, loading: Wait });
const ConvertTool = dynamic(() => import("./convert-tool").then((part) => part.ConvertTool), { ssr: false, loading: Wait });
const SchemaTool = dynamic(() => import("./schema-tool").then((part) => part.SchemaTool), { ssr: false, loading: Wait });

/** Change the address without going anywhere. */
function readdress(change: (asked: URLSearchParams) => void) {
  const address = new URL(window.location.href);
  change(address.searchParams);
  if (address.href !== window.location.href) window.history.replaceState(window.history.state, "", address);
}

/** The workspace: one document, and five tools that look at it. */
export function Viewer() {
  useLocale();
  const [doc] = useState(() => new JsonDocument().begin(ferry(), { name: "ferry.json", hint: "json" }, REST));
  const state = useDocument(doc);
  const { name, version, summary, undo: past, redo: future } = state;
  const { indent, lens } = usePreferences();

  // ---- where somebody is ----
  const [tool, setTool] = useState<Tool>("inspect");
  const [view, setView] = useState<View>("map");
  const [only, setOnly] = useState<PaneName | null>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [jump, setJump] = useState<{ offset: number } | null>(null);
  const [asking, setAsking] = useState<ValueRequest | null>(null);
  const [mended, setMended] = useState<{ fixes: Fix[]; version: number } | null>(null);

  const go = (next: Tool) => {
    setTool(next);
    readdress((asked) => (next === "inspect" ? asked.delete("tab") : asked.set("tab", next === "compare" ? "diff" : next)));
  };
  const desk: Desk = {
    doc,
    tool,
    go,
    askValue: setAsking,
    zoom,
    setZoom,
    showText: (offset) => {
      go("inspect");
      setView("text");
      if (only !== "text") setOnly(null);
      setJump({ offset });
    },
  };

  // ---- what the tools work on: something of their own, or by themselves the open document ----
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [conversion, setConversion] = useState<Conversion | null>(null);
  const [checking, setChecking] = useState<Checking | null>(null);
  const [tableView, setTableView] = useState<TableView>(newTableView);
  const works = { comparison, setComparison, conversion, setConversion, checking, setChecking };
  /** Whether the address brings a document. It has to be known before the one that this browser kept is back. */
  const arrived = useRef(false);
  useEffect(() => {
    arrived.current = addressBrings(window.location.search);
  }, []);
  const drafts = useDrafts(doc, works, () => arrived.current);
  // A message that offers Undo goes when something else has been changed.
  useEffect(() => edited(), [version, comparison, conversion, checking]);

  const here = { name, text: doc.text };
  const { opened } = doc.meta;
  const shownComparison: Comparison =
    comparison ??
    (opened !== doc.text
      ? { ...newComparison, left: { name: t("{name} as it was opened", { name }), text: opened }, right: here }
      : drafts.own
        ? { ...newComparison, left: here }
        : { ...newComparison, ...sampleComparison() });
  const shownConversion: Conversion = conversion ?? { ...newConversion, input: here };
  const ownSchema = useOwnSchema(doc, newChecking.options, tool === "schema" && checking === null);
  const shownChecking: Checking = checking ?? { ...newChecking, schema: { name: `${stem(name)}.schema.json`, text: ownSchema } };

  const compared = useComparison(shownComparison, tool === "compare");
  const converted = useConversion(shownConversion, tool === "convert");
  const check = useCheck(doc, shownChecking.schema.text, tool === "schema");
  const table = useTable(doc, tableView, tool === "table");

  const opening = useOpening({ doc, tool, go, shown: { comparison: shownComparison, conversion: shownConversion, checking: shownChecking }, works, drafts });

  // ---- coming and going ----
  const begin = useEffectEvent(() => {
    const wanted = opening.start();
    if (wanted !== tool) setTool(wanted);
  });
  useEffect(() => {
    // The first picture is the same for everybody. What the address asks for comes right after it.
    const timer = setTimeout(() => begin(), 0);
    return () => clearTimeout(timer);
  }, []);
  // As soon as somebody works on something of their own, the address must not bring the sample back.
  useEffect(() => {
    if (past === null) return;
    readdress((asked) => {
      for (const one of ["sample", "at", "from"]) asked.delete(one);
    });
  }, [past]);
  useClose(doc);

  // ---- doing things ----
  const mend = () =>
    attempt(async () => {
      const fixes = await doc.mend(t("Mend"));
      setMended({ fixes, version: doc.snapshot().version });
    });
  const infer = (options: Checking["options"]) =>
    attempt(async () => {
      await doc.settled();
      setChecking({ options, schema: { name: `${stem(name)}.schema.json`, text: await doc.engine.ask("infer", { options }) } });
    });
  const exportMain = () => {
    if (tool === "table") void saveTable(doc, table);
    else if (tool === "compare") void savePatch(compared);
    else if (tool === "convert") void saveConverted(shownConversion, converted);
    else if (tool === "schema") saveSchema(shownChecking.schema);
    else saveDocument(doc);
  };

  // Comparing and converting are about other texts than the open document.
  const texts = tool === "compare" ? [shownComparison.left, shownComparison.right] : tool === "convert" ? [shownConversion.input, { name: outputName(shownConversion), text: converted.output?.text ?? "" }] : null;

  const onDocument = tool === "inspect" || tool === "table" || tool === "schema";
  const broken = Boolean(summary?.faultCount);
  const commands: Command[] = [
    { id: "open-file", title: t("Open a file"), group: t("Document"), keys: "mod+o", run: () => opening.pick() },
    { id: "paste-text", title: t("Paste a text"), group: t("Document"), run: opening.paste },
    { id: "export", title: t("Export"), group: t("Document"), keys: "mod+s", also: "save download", run: exportMain },
    { id: "copy-document", title: t("Copy the document"), group: t("Document"), run: () => void copy(doc.text, t("Document copied")) },
    { id: "clear", title: t("Clear"), group: t("Document"), run: opening.clear },
    { id: "undo", title: t("Undo"), group: t("Edit"), keys: "mod+z", when: onDocument && past !== null, run: () => undo(doc) },
    { id: "redo", title: t("Redo"), group: t("Edit"), keys: ["mod+shift+z", "mod+y"], when: onDocument && future !== null, run: () => redo(doc) },
    { id: "mend", title: t("Mend it"), group: t("Edit"), when: broken, also: "repair fix", run: () => void mend() },
    { id: "format", title: t("Format"), group: t("Edit"), also: "pretty print indent", run: () => void layOut(doc, indent) },
    { id: "minify", title: t("Minify"), group: t("Edit"), run: () => void layOut(doc, "min") },
    { id: "sort-keys", title: t("Sort keys"), group: t("Edit"), run: () => void layOut(doc, indent, true) },
    { id: "search", title: t("Search keys and values"), group: t("Go to"), keys: "mod+f", when: onDocument, also: "find jsonpath query", run: () => document.querySelector<HTMLElement>("[data-search-field]")?.focus() },
    { id: "zoom-out", title: t("Whole document"), group: t("Go to"), when: zoom !== null, run: () => setZoom(null) },
    { id: "lens", title: t("Lens"), group: t("Go to"), run: () => setPreferences({ lens: !lens }) },
    { id: "expand-all", title: t("Expand all"), group: t("Go to"), when: tool === "inspect", run: () => void doc.fold({ node: 0, all: true, open: true }) },
    { id: "collapse-all", title: t("Collapse all"), group: t("Go to"), when: tool === "inspect", run: () => void doc.fold({ depth: 1 }) },
    ...TOOLS.map(({ id, name: title, about }, k) => ({ id: `tool-${id}`, title: t(title), group: t("Tools"), keys: String(k + 1), also: about, run: () => go(id) })),
  ];
  useCommands(commands);
  useValueCommands(desk, onDocument);

  const exportMenu =
    tool === "table" ? (
      <TableExport doc={doc} table={table} />
    ) : tool === "compare" ? (
      <PatchExport compared={compared} />
    ) : tool === "convert" ? (
      <ConvertExport conversion={shownConversion} converted={converted} onOpen={opening.open} />
    ) : tool === "schema" ? (
      <SchemaExport schema={shownChecking.schema} check={check} lines={() => faultLines(check.report)} />
    ) : (
      <DocumentExport doc={doc} />
    );

  return (
    <DeskProvider value={desk}>
      <main id="content" className="desk" data-tool={tool}>
        <h1 className="sr">Viewer</h1>
        <ToolRow openMenu={<OpenMenu opening={opening} drafts={drafts} />} exportMenu={exportMenu} />
        <div className="tool" id="tool" role="tabpanel" aria-labelledby={`tab-${tool}`}>
          {onDocument ? (
            <>
              <PathBar>
                <Find />
              </PathBar>
              {broken ? (
                <FaultBar onMend={() => void mend()} />
              ) : mended && mended.version === version ? (
                <Mended
                  className="mended-bar"
                  fixes={mended.fixes}
                  onClose={() => setMended(null)}
                  onShow={desk.showText}
                  onUndo={() => {
                    doc.undo();
                    setMended(null);
                  }}
                />
              ) : null}
            </>
          ) : null}
          {tool === "inspect" ? (
            <Inspect view={view} onView={setView} only={only} onOnly={setOnly} jump={jump} onJumped={() => setJump(null)} />
          ) : tool === "table" ? (
            <TableTool table={table} view={tableView} onView={setTableView} />
          ) : tool === "compare" ? (
            <CompareTool comparison={shownComparison} compared={compared} onChange={setComparison} opening={opening} />
          ) : tool === "convert" ? (
            <ConvertTool conversion={shownConversion} converted={converted} onChange={setConversion} opening={opening} />
          ) : (
            <SchemaTool checking={shownChecking} check={check} onChange={setChecking} onInfer={(options) => void infer(options)} />
          )}
        </div>
        <StatusBar drafts={drafts} busy={opening.busy} texts={texts} />
        {opening.field}
        {asking ? <ValueDialog request={asking} onClose={() => setAsking(null)} /> : null}
      </main>
    </DeskProvider>
  );
}

"use client";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { PasteDialog } from "@/components/ui/paste-dialog";
import { locale, t } from "@/i18n";
import { isWriting, toast, useIntake } from "@/kit";
import { attempt } from "@/lib/attempt";
import type { JsonDocument } from "@/lib/document";
import { readCsv, readYaml } from "@/lib/engine";
import { ACCEPT, hintOf, notationOf, readText, type Notation } from "@/lib/files";
import { takeOver } from "@/lib/handover";
import { fromPointer } from "@/lib/json/paths";
import { LARGE, WRECK, brokenFerry, csvSample, inLanguage, orderAfter, orderBefore, sampleName, samples, yamlSample } from "@/lib/samples";
import { sizeLabel } from "@/lib/words";
import { sayWithUndo } from "./actions";
import type { Tool } from "./desk";
import type { Drafts, KeptDocument, Works } from "./use-drafts";
import { newConversion, stem, type Checking, type Comparison, type Conversion, type Named } from "./work";

interface Incoming extends Named {
  notation: Notation;
}

const LARGE_NAME = "event-log.json";
const NAMES: Record<Notation, string> = { json: "JSON", yaml: "YAML", csv: "CSV" };
const NOTHING: Named = { name: "", text: "" };

const incoming = async (file: File): Promise<Incoming> => ({ name: file.name, text: await readText(file), notation: notationOf(file.name) });

/** Whatever it was, as JSON. */
async function asJson({ name, text, notation }: Incoming): Promise<Named> {
  if (notation === "json") return { name, text };
  return { name: `${stem(name)}.json`, text: notation === "yaml" ? await readYaml(text) : await readCsv(text, newConversion.reading) };
}

const isSchema = ({ name, text }: Named) => /\.schema\.json$/i.test(name) || /^\s*\{[^{}]{0,400}"\$schema"\s*:\s*"[^"]*json-schema/.test(text);

const pairs = new Map<string, Pick<Comparison, "left" | "right">>();

/** Two states of an order, for whoever has nothing to compare at hand. */
export function sampleComparison(): Pick<Comparison, "left" | "right"> {
  let pair = pairs.get(locale());
  if (!pair) {
    pair = { left: { name: "order.json", text: inLanguage(orderBefore()) }, right: { name: "order-changed.json", text: inLanguage(orderAfter()) } };
    pairs.set(locale(), pair);
  }
  return pair;
}

/** Whether the address names a document, which then wins over the one this browser kept. */
export function addressBrings(search: string): boolean {
  const asked = new URLSearchParams(search);
  const wanted = asked.get("sample");
  return asked.get("from") === "map" || wanted === LARGE || wanted === WRECK || samples.some(({ id }) => id === wanted);
}

export interface Opening {
  busy: string | null;
  /** Ask for a file. When comparing, a side can be named that a single file is for. */
  pick: (side?: "left" | "right") => void;
  paste: () => void;
  sample: (id: string) => void;
  /** Take the open document over into this tool. */
  bring: (side?: "left" | "right") => void;
  /** Open a text that another tool made, or the document from before. */
  open: (what: Named | KeptDocument) => void;
  clear: () => void;
  /** Do what the address asks for. Returns the tool it names. */
  start: () => Tool;
  /** The file field, the veil while dragging, and the dialog for pasting. */
  field: ReactNode;
}

interface Shown {
  comparison: Comparison;
  conversion: Conversion;
  checking: Checking;
}

/** Every way a text can come in, and where it goes: that depends on the tool that is open. */
export function useOpening({ doc, tool, go, shown, works, drafts }: { doc: JsonDocument; tool: Tool; go: (tool: Tool) => void; shown: Shown; works: Works; drafts: Drafts }): Opening {
  const { comparison, conversion, checking } = shown;
  const { setComparison, setConversion, setChecking } = works;
  const [busy, setBusy] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);

  /** Say what is going on while something takes a while. */
  const during = async (words: string, work: () => Promise<unknown>) => {
    setBusy(words);
    await attempt(work);
    setBusy(null);
  };

  const open = ({ name, text }: Named, isSample = false) => {
    if (!text.trim()) {
      toast.info(t("There is nothing in it: the text is empty."), { id: "trouble" });
      return;
    }
    drafts.putAside();
    doc.load(text, { name, hint: hintOf(name), label: t("Open {name}", { name }), sample: isSample });
    sayWithUndo(doc, t("Opened {name} ({size})", { name, size: sizeLabel(new Blob([text]).size) }));
  };

  /** One text goes to the side that was asked for or is still free, two are a pair. */
  const compareThese = ([first, second]: Named[], side?: "left" | "right" | null) => {
    const { left, right } = comparison;
    if (second) {
      setComparison({ ...comparison, left: first, right: second });
      return;
    }
    const to = side ?? (left.text.trim() ? "right" : "left");
    setComparison({ ...comparison, [to]: first });
    if (left.text.trim() && right.text.trim())
      toast.info(to === "left" ? t("{name} is the original now.", { name: first.name }) : t("{name} is the changed document now.", { name: first.name }), { id: "change", action: { label: t("Undo"), onClick: () => setComparison(comparison) } });
  };

  /** A text for converting. It never goes to the notation that it already has. */
  const convertThis = ({ name, text, notation }: Incoming, to = conversion.to) => {
    const other = notation === "json" ? "yaml" : "json";
    setConversion({ ...conversion, input: { name, text }, from: notation, to: to === notation ? other : to });
  };

  const receive = async (list: Incoming[], side?: "left" | "right" | null) => {
    const [first] = list;
    if (tool === "compare") compareThese(await Promise.all(list.map(asJson)), side);
    else if (tool === "convert") convertThis(first);
    else if (tool === "schema" && first.notation === "json" && isSchema(first)) setChecking({ ...checking, schema: { name: first.name, text: first.text } });
    else {
      open(await asJson(first));
      if (first.notation === "json") return;
      toast.info(t("{name} was read as {format} and is JSON now.", { name: first.name, format: NAMES[first.notation] }), {
        id: "read-as",
        duration: 12_000,
        action: {
          label: t("Change how it is read"),
          onClick: () => {
            convertThis(first, "json");
            go("convert");
          },
        },
      });
    }
  };

  /** The side whose menu opened the file dialog. */
  const asked = useRef<"left" | "right" | null>(null);
  const intake = useIntake({
    accept: ACCEPT,
    multiple: tool === "compare",
    dropText: tool === "compare" ? t("Drop one or two files to compare them") : t("Drop the file to open it"),
    onFiles: (files, how) => {
      const side = how === "picked" ? asked.current : null;
      void during(t("Reading {name}", { name: files[0].name }), async () => receive(await Promise.all(files.slice(0, 2).map(incoming)), side));
    },
  });

  const takeText = (text: string) => {
    const notation = tool === "convert" ? conversion.from : "json";
    void attempt(() => receive([{ name: `pasted.${notation}`, text, notation }]));
  };
  const onText = useEffectEvent((event: ClipboardEvent | DragEvent, data: DataTransfer | null) => {
    if (event.defaultPrevented || isWriting(event.target) || data?.files.length || document.querySelector("dialog:modal")) return;
    const text = data?.getData("text/plain") ?? "";
    if (!text.trim()) return;
    event.preventDefault();
    takeText(text);
  });
  useEffect(() => {
    const paste = (event: ClipboardEvent) => onText(event, event.clipboardData);
    const drop = (event: DragEvent) => onText(event, event.dataTransfer);
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("text/plain") && !isWriting(event.target)) event.preventDefault();
    };
    window.addEventListener("paste", paste);
    window.addEventListener("drop", drop);
    window.addEventListener("dragover", over);
    return () => {
      window.removeEventListener("paste", paste);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragover", over);
    };
  }, []);

  const large = (fresh: boolean) => during(t("Writing and reading 25 MB on this device"), () => doc.loadLarge(25, LARGE_NAME, t("Open {name}", { name: LARGE_NAME }), fresh));

  const sample = (id: string) => {
    if (tool === "compare") setComparison({ ...comparison, ...sampleComparison() });
    else if (tool === "convert") {
      const { from } = conversion;
      const [name, text] = from === "yaml" ? ["deployment.yaml", yamlSample] : from === "csv" ? ["users.csv", csvSample] : ["order.json", orderBefore()];
      setConversion({ ...conversion, input: { name, text: inLanguage(text) } });
    } else if (id === LARGE) {
      drafts.putAside();
      void large(false).then(() => sayWithUndo(doc, t("Generated a 25 MB sample on your device.")));
    } else {
      const found = samples.find((one) => one.id === id);
      if (found) open({ name: sampleName(id), text: inLanguage(found.text()) }, true);
    }
  };

  const start = (): Tool => {
    const asked = new URLSearchParams(window.location.search);
    const tab = asked.get("tab");
    const wanted = asked.get("sample");
    const place = asked.get("at");
    const path = (place && fromPointer(place)) || undefined;
    const found = samples.find(({ id }) => id === wanted);
    if (asked.get("from") === "map") {
      void takeOver().then((taken) => {
        if (taken) doc.load(taken.text, { name: taken.name, hint: taken.hint, label: t("Open {name}", { name: taken.name }), path: taken.path });
      });
    } else if (wanted === LARGE) void large(true);
    // The page was drawn with this one, so it is open already.
    else if (wanted === "ferry") {
      if (path) void doc.select({ path }, "load");
    } else if (found || wanted === WRECK) {
      const name = found ? sampleName(found.id) : "ferry.json";
      doc.load(found ? inLanguage(found.text()) : brokenFerry(), { name, hint: hintOf(name), label: name, path, fresh: true });
    }
    return wanted === "diff" || tab === "diff" || tab === "compare" ? "compare" : tab === "convert" || tab === "table" || tab === "schema" ? tab : "inspect";
  };

  return {
    busy,
    pick: (side) => {
      asked.current = side ?? null;
      intake.pick();
    },
    paste: () => setPasting(true),
    sample,
    bring: (side = "left") => {
      const here: Named = { name: doc.meta.name, text: doc.text };
      if (tool === "compare") setComparison({ ...comparison, [side]: here });
      else convertThis({ ...here, notation: "json" });
    },
    open: (what) => {
      open(what);
      if (tool === "compare" || tool === "convert") go("inspect");
    },
    clear: () => {
      if (tool === "compare") {
        setComparison({ ...comparison, left: NOTHING, right: NOTHING });
        toast.info(t("Both sides are empty now."), { id: "change", action: { label: t("Undo"), onClick: () => setComparison(comparison) } });
      } else if (tool === "convert") {
        setConversion({ ...conversion, input: NOTHING });
        toast.info(t("The input is empty now."), { id: "change", action: { label: t("Undo"), onClick: () => setConversion(conversion) } });
      } else {
        doc.load("", { name: "untitled.json", label: t("Clear") });
        drafts.forget();
        sayWithUndo(doc, t("Cleared. The saved copy on this device was removed too."));
      }
    },
    start,
    field: (
      <>
        {intake.field}
        {pasting ? <PasteDialog title={tool === "convert" ? t("Paste {format}", { format: NAMES[conversion.from] }) : t("Paste JSON")} action={t("Open")} onText={takeText} onClose={() => setPasting(false)} /> : null}
      </>
    ),
  };
}

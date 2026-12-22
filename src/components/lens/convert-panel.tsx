"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeftRight, ArrowRight, Copy, Download, FileInput, FolderOpen, Loader2, Sparkles, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { engine } from "@/lib/json/client";
import { defaultConvertOptions, type ConvertOptions, type ConvertResult, type SourceFormat, type TargetFormat } from "@/lib/json/convert";
import { csvSample, samples, yamlSample } from "@/lib/json/samples";
import { CodeEditor, type EditorLanguage } from "./code-editor";
import { copyText, downloadText, pickFile, readFileText } from "./io";
import { useSampleText, type DocumentInput } from "./sample-text";
import { diagnostic, locationLabel, yamlDiagnostic } from "./messages";

export interface ConvertInput {
  text: DocumentInput;
  from: SourceFormat;
  to: TargetFormat;
}

const LABEL: Record<TargetFormat, string> = { json: "JSON", yaml: "YAML", csv: "CSV", typescript: "TypeScript" };
const EXT: Record<TargetFormat, string> = { json: "json", yaml: "yaml", csv: "csv", typescript: "ts" };
const LANG: Record<TargetFormat, EditorLanguage> = { json: "json", yaml: "yaml", csv: "csv", typescript: "typescript" };
const TARGETS: Record<SourceFormat, TargetFormat[]> = {
  json: ["yaml", "csv", "typescript"],
  yaml: ["json", "csv", "typescript"],
  csv: ["json", "yaml", "typescript"],
};

interface ConvertPanelProps {
  input: ConvertInput;
  onInput: (next: ConvertInput) => void;
  /** The current text of the Inspect tab, for "From Inspect". */
  getInspectText: () => string;
  onSendToInspect: (text: string) => void;
}

export function ConvertPanel({ input, onInput, getInspectText, onSendToInspect }: ConvertPanelProps) {
  const { from, to } = input;
  const text = useSampleText(input.text);
  const [options, setOptions] = useState<ConvertOptions>(defaultConvertOptions);
  const [converted, setConverted] = useState<{
    text: string;
    from: SourceFormat;
    to: TargetFormat;
    options: ConvertOptions;
    result: ConvertResult;
  } | null>(null);
  // Never offer the previous file under a new extension while a conversion
  // is pending, including when the language of a built-in example changes.
  const result = converted && converted.text === text && converted.from === from && converted.to === to && converted.options === options
    ? converted.result
    : null;
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (text.trim() === "") {
        setConverted(null);
        setBusy(false);
        return;
      }
      setBusy(true);
      engine()
        .call("convert", { text, from, to, options })
        .then((res) => {
          if (!cancelled) setConverted({ text, from, to, options, result: res });
        })
        .catch((err: Error) => {
          if (!cancelled) setConverted({ text, from, to, options, result: { ok: false, error: { message: err.message } } });
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text, from, to, options]);

  const setFrom = (next: SourceFormat) => onInput({ ...input, from: next, to: TARGETS[next].includes(to) ? to : TARGETS[next][0] });
  const opt = <K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) => setOptions((o) => ({ ...o, [key]: value }));

  const open = async () => {
    const file = await pickFile(".json,.geojson,.yaml,.yml,.csv,.tsv,.txt,application/json,text/csv,text/plain");
    if (!file) return;
    const content = await readFileText(file);
    if (content === null) return;
    const ext = file.name.split(".").pop()?.toLowerCase();
    const detected: SourceFormat =
      ext === "yaml" || ext === "yml" ? "yaml" : ext === "csv" || ext === "tsv" ? "csv" : ext === "json" || ext === "geojson" ? "json" : from;
    onInput({ text: content, from: detected, to: TARGETS[detected].includes(to) ? to : TARGETS[detected][0] });
  };

  const sample = () => {
    const sampleText = from === "yaml" ? yamlSample : from === "csv" ? csvSample : (samples.find((s) => s.id === "users")?.text ?? "");
    onInput({ text: { seed: sampleText }, from, to });
  };

  const output = result?.ok ? result.text : "";
  const canSwap = to !== "typescript" && result?.ok === true;
  const csvInvolved = from === "csv" || to === "csv";
  const errorOffset = result && !result.ok && "offset" in result.error && typeof result.error.offset === "number" ? result.error.offset : null;
  // Tabs and minified output only exist for JSON; fall back to two spaces elsewhere.
  const indentValue = to === "yaml" && (options.indent === "tab" || options.indent === "min") ? "2" : options.indent;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2 text-xs">
        {to === "json" || to === "yaml" ? (
          <div className="flex items-center gap-2">
            <Label htmlFor="cv-indent" className="text-xs font-normal text-muted-foreground">
              Indent
            </Label>
            <Select value={indentValue} onValueChange={(v) => opt("indent", v as ConvertOptions["indent"])}>
              <SelectTrigger id="cv-indent" size="sm" className="min-w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="2">2 spaces</SelectItem>
                <SelectItem value="4">4 spaces</SelectItem>
                {to === "json" ? <SelectItem value="tab">Tabs</SelectItem> : null}
                {to === "json" ? <SelectItem value="min">Minified</SelectItem> : null}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {csvInvolved ? (
          <>
            <div className="flex items-center gap-2">
              <Label htmlFor="cv-delim" className="text-xs font-normal text-muted-foreground">
                Separator
              </Label>
              <Select value={options.delimiter} onValueChange={(v) => opt("delimiter", v as ConvertOptions["delimiter"])}>
                <SelectTrigger id="cv-delim" size="sm" className="min-w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{from === "csv" ? "Detect" : "Comma"}</SelectItem>
                  {from === "csv" ? <SelectItem value=",">Comma ,</SelectItem> : null}
                  <SelectItem value=";">Semicolon ;</SelectItem>
                  <SelectItem value={"\t"}>Tab</SelectItem>
                  <SelectItem value="|">Pipe |</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Toggle id="cv-header" label="Header row" checked={options.header} onChange={(v) => opt("header", v)} />
            <Toggle
              id="cv-nested"
              label={from === "csv" ? "Rebuild nested keys (a.b)" : "Flatten nested keys (a.b)"}
              checked={options.nested}
              onChange={(v) => opt("nested", v)}
            />
            {from === "csv" ? (
              <Toggle id="cv-types" label="Detect numbers and booleans" checked={options.inferTypes} onChange={(v) => opt("inferTypes", v)} />
            ) : null}
          </>
        ) : null}
        {to === "typescript" ? (
          <div className="flex items-center gap-2">
            <Label htmlFor="cv-root" className="text-xs font-normal text-muted-foreground">
              Root name
            </Label>
            <input
              id="cv-root"
              dir="ltr"
              value={options.rootName}
              onChange={(e) => opt("rootName", e.target.value.replace(/[^A-Za-z0-9_]/g, ""))}
              className="h-7 w-32 rounded-md border bg-background px-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          className="ms-auto"
          disabled={!canSwap}
          onClick={() => onInput({ text: output, from: to as SourceFormat, to: from })}
        >
          <ArrowLeftRight /> Swap direction
        </Button>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1">
        <section aria-label="Input" className="flex min-h-0 min-w-0 flex-col border-b md:border-r md:border-b-0">
          <div className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1.5 [scrollbar-width:none]">
            <Select value={from} onValueChange={(v) => setFrom(v as SourceFormat)}>
              <SelectTrigger size="sm" className="w-24 font-medium" aria-label="Input format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="json">JSON</SelectItem>
                <SelectItem value="yaml">YAML</SelectItem>
                <SelectItem value="csv">CSV</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" onClick={() => void open()}>
              <FolderOpen /> Open
            </Button>
            <Button variant="ghost" size="sm" onClick={sample}>
              <Sparkles /> Sample
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onInput({ text: getInspectText(), from: "json", to: TARGETS.json.includes(to) ? to : "yaml" })}
            >
              <FileInput /> From Inspect
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="ms-auto"
              aria-label="Clear input"
              disabled={text === ""}
              onClick={() => onInput({ text: "", from, to })}
            >
              <Trash2 />
            </Button>
          </div>
          <div className="relative min-h-0 flex-1">
            <CodeEditor
              value={text}
              onChange={(v) => onInput({ text: v, from, to })}
              language={LANG[from]}
              errorOffset={errorOffset}
              placeholder={`Paste ${LABEL[from]} here, or open a file`}
              ariaLabel={`${LABEL[from]} input`}
              className="absolute inset-0"
            />
          </div>
        </section>

        <section aria-label="Output" className="flex min-h-0 min-w-0 flex-col">
          <div className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1.5 [scrollbar-width:none]">
            <ArrowRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
            <Select value={to} onValueChange={(v) => onInput({ ...input, to: v as TargetFormat })}>
              <SelectTrigger size="sm" className="w-32 font-medium" aria-label="Output format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TARGETS[from].map((t) => (
                  <SelectItem key={t} value={t}>
                    {LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {busy ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
            <div className="ms-auto flex items-center gap-1">
              {to === "json" ? (
                <Button variant="ghost" size="sm" disabled={!output} onClick={() => onSendToInspect(output)}>
                  <SquareArrowOutUpRight /> Open in Inspect
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" disabled={!output} onClick={() => void copyText(output, `${LABEL[to]} copied`)}>
                <Copy /> Copy
              </Button>
              <Button variant="ghost" size="sm" disabled={!output} onClick={() => downloadText(output, `converted.${EXT[to]}`)}>
                <Download /> Download
              </Button>
            </div>
          </div>
          {result && !result.ok ? (
            <div className="m-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm" role="alert">
              <div className="flex items-center gap-2 font-medium text-destructive">
                <AlertTriangle className="size-4" /> {`The ${LABEL[from]} input could not be converted`}
              </div>
              <p translate="no" className="mt-1 break-words text-muted-foreground">
                {result.error.line ? locationLabel(result.error.line, result.error.column) + ": " : ""}
                {result.error.yamlCode ? yamlDiagnostic(result.error.yamlCode, result.error.message) : diagnostic(result.error.message)}
              </p>
            </div>
          ) : (
            <>
              {result?.ok && result.note ? <div translate="no" className="border-b bg-brand-soft/60 px-3 py-1.5 text-xs break-words">{diagnostic(result.note)}</div> : null}
              <div className="relative min-h-0 flex-1">
                <CodeEditor
                  value={output}
                  language={LANG[to]}
                  readOnly
                  placeholder={`${LABEL[to]} output appears here`}
                  ariaLabel={`${LABEL[to]} output`}
                  className="absolute inset-0"
                />
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
    </div>
  );
}

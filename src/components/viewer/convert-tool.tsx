"use client";
import { ArrowLeftRight, ArrowUpRight, Copy, FileInput, FileOutput } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState, type ReactNode } from "react";
import type { FieldHandle } from "@/components/editor/code-field";
import { t } from "@/i18n";
import { copy } from "@/kit";
import type { Notation } from "@/lib/files";
import type { Delimiter } from "@/lib/json/table";
import type { Indent } from "@/lib/json/write";
import { sayTrouble } from "@/lib/words";
import type { Opening } from "./use-opening";
import type { Converted } from "./use-conversion";
import { Views } from "./views";
import { FORMAT_NAMES, outputName, type Conversion, type Target } from "./work";

const CodeField = dynamic(() => import("@/components/editor/code-field"), { ssr: false, loading: () => <div className="code-host" /> });

const PARTS = [
  { id: "input", name: "Input", Icon: FileInput },
  { id: "output", name: "Output", Icon: FileOutput },
] as const;
const FROM: readonly Notation[] = ["json", "yaml", "csv"];
const TO: readonly Target[] = ["json", "lines", "yaml", "csv", "types"];
const EDITOR = { json: "json", lines: "json", yaml: "yaml", csv: "csv", types: "types" } as const;
const PASTE = { json: "Paste JSON here, or open a file", yaml: "Paste YAML here, or open a file", csv: "Paste CSV here, or open a file" };
const WAITS: Record<Target, string> = { json: "The JSON output appears here", lines: "The JSON Lines output appears here", yaml: "The YAML output appears here", csv: "The CSV output appears here", types: "The TypeScript output appears here" };

const SEPARATORS: readonly [Delimiter, string][] = [
  [",", "Comma ,"],
  [";", "Semicolon ;"],
  ["\t", "Tab"],
  ["|", "Pipe |"],
];

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <label className="pick">
      <span>{label}</span>
      <select className="field" value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map(([one, name]) => (
          <option key={one} value={one}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One of a few notations: neighbouring blocks, or on a phone the list of the phone. */
function Notations<T extends string>({ word, label, value, list, names, onChange }: { word: string; label: string; value: T; list: readonly T[]; names: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <div className="convert-way">
      <span aria-hidden="true">{word}</span>
      <div className="choice" role="group" aria-label={label} translate="no">
        {list.map((one) => (
          <button key={one} type="button" aria-pressed={value === one} onClick={() => onChange(one)}>
            {names[one]}
          </button>
        ))}
      </div>
      <select className="field" aria-label={label} translate="no" value={value} onChange={(event) => onChange(event.target.value as T)}>
        {list.map((one) => (
          <option key={one} value={one}>
            {names[one]}
          </option>
        ))}
      </select>
    </div>
  );
}

const FROM_NAMES: Record<Notation, string> = { json: "JSON", yaml: "YAML", csv: "CSV" };

/** One notation in, another one out. Every digit survives the way. */
export function ConvertTool({ conversion, converted, onChange, opening }: { conversion: Conversion; converted: Converted; onChange: (next: Conversion) => void; opening: Opening }) {
  const field = useRef<FieldHandle>(null);
  const [part, setPart] = useState<"input" | "output">(conversion.input.text.trim() ? "output" : "input");
  const { input, from, to, reading, writing } = conversion;
  const { output, trouble, fault, busy } = converted;
  const read = (change: Partial<Conversion["reading"]>) => onChange({ ...conversion, reading: { ...reading, ...change } });
  const write = (change: Partial<Conversion["writing"]>) => onChange({ ...conversion, writing: { ...writing, ...change } });
  const name = outputName(conversion);
  const spaced: readonly Indent[] = to === "json" ? ["2", "4", "tab", "fit", "min"] : ["2", "4"];
  const INDENT_NAMES: Record<Indent, string> = { "2": "2 spaces", "4": "4 spaces", tab: "Tabs", fit: "Short lists on one line", min: "Minified" };

  const options: ReactNode =
    to === "json" || to === "yaml" ? (
      <>
        <Pick label="Indentation" value={spaced.includes(writing.indent) ? writing.indent : "2"} options={spaced.map((one) => [one, INDENT_NAMES[one]] as const)} onChange={(indent) => write({ indent })} />
        {to === "json" ? <Switch label="Sort keys" checked={writing.sort} onChange={(sort) => write({ sort })} /> : null}
      </>
    ) : to === "csv" ? (
      <>
        <Pick label="Separator" value={writing.delimiter} options={SEPARATORS} onChange={(delimiter) => write({ delimiter })} />
        <Switch label="Header row" checked={writing.header} onChange={(header) => write({ header })} />
        <Switch label="Flatten nested keys (a.b)" checked={writing.nested} onChange={(nested) => write({ nested })} />
      </>
    ) : to === "types" ? (
      <label className="pick">
        <span>Root name</span>
        <input className="field data" value={writing.rootName} spellCheck={false} autoComplete="off" autoCapitalize="off" maxLength={60} onChange={(event) => write({ rootName: event.target.value.replace(/\W/g, "") })} />
      </label>
    ) : null;

  return (
    <div className="panes convert" data-part={part}>
      <div className="band convert-band">
        <Notations
          word="From"
          label="Input format"
          value={from}
          list={FROM}
          names={FROM_NAMES}
          // Nobody chooses an input to get the same thing back. For new spacing or another separator it can still be chosen.
          onChange={(next) => onChange({ ...conversion, from: next, to: next === to ? (next === "json" ? "yaml" : "json") : to })}
        />
        <button
          type="button"
          className="icon-btn"
          aria-label="Swap direction"
          title={to === "types" ? t("TypeScript cannot be read back.") : t("Swap direction")}
          disabled={!output?.text || to === "types"}
          onClick={() => {
            if (!output) return;
            onChange({ ...conversion, input: { name, text: output.text }, from: to === "lines" ? "json" : (to as Notation), to: from });
          }}
        >
          <ArrowLeftRight size={18} aria-hidden="true" />
        </button>
        <Notations word="To" label="Output format" value={to} list={TO} names={FORMAT_NAMES} onChange={(next) => onChange({ ...conversion, to: next })} />
      </div>

      <section className="pane" data-part="input" aria-label="Input">
        <div className="pane-head">
          <h2>Input</h2>
          <span className="pane-file data" data-user-content="">
            {input.name}
          </span>
        </div>
        {from === "csv" ? (
          <div className="options">
            <Pick label="Separator" value={reading.delimiter} options={[["auto", "Detect"], ...SEPARATORS]} onChange={(delimiter) => read({ delimiter })} />
            <Switch label="Header row" checked={reading.header} onChange={(header) => read({ header })} />
            <Switch label="Rebuild nested keys (a.b)" checked={reading.nested} onChange={(nested) => read({ nested })} />
            <Switch label="Detect numbers and booleans" checked={reading.detect} onChange={(detect) => read({ detect })} />
          </div>
        ) : null}
        <CodeField ref={field} label={t("Input")} hint={t(PASTE[from])} notation={from} value={input.text} fault={fault} onChange={(text) => onChange({ ...conversion, input: { ...input, text } })} />
        {trouble ? (
          <p className="field-fault" role="status">
            <span>{sayTrouble(trouble)}</span>{" "}
            {fault === null ? null : (
              <button
                type="button"
                className="plain"
                onClick={() => {
                  setPart("input");
                  field.current?.show(fault);
                }}
              >
                Show the place
              </button>
            )}
          </p>
        ) : null}
      </section>

      <section className="pane" data-part="output" aria-label="Output">
        <div className="pane-head">
          <h2>Output</h2>
          <span className="pane-file data" data-user-content="">
            {output?.text ? name : ""}
          </span>
          {to === "json" || to === "lines" ? (
            <button type="button" className="btn small" disabled={!output?.text} onClick={() => output && opening.open({ name, text: output.text })}>
              <ArrowUpRight size={16} aria-hidden="true" />
              Open in Inspect
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Copy the result" title="Copy the result" disabled={!output?.text} onClick={() => void copy(output?.text ?? "", t("Result copied"))}>
            <Copy size={17} aria-hidden="true" />
          </button>
        </div>
        {options ? <div className="options">{options}</div> : null}
        {output?.text ? (
          <CodeField key={to} label={t("Output")} notation={EDITOR[to]} value={output.text} unit={writing.indent === "4" ? "    " : "  "} readOnly />
        ) : (
          <p className="pane-empty" data-user-content="">
            {output?.empty ? t("The array is empty, so there are no rows to write.") : trouble ? t("The input could not be converted. The reason is below it.") : busy ? t("Working…") : t(WAITS[to])}
          </p>
        )}
        {output?.list ? (
          <p className="table-facts" data-user-content="">
            {t('Used the "{token}" array as the rows.', { token: output.list })}
          </p>
        ) : null}
      </section>
      <Views list={PARTS} shown={part} onShow={setPart} />
    </div>
  );
}

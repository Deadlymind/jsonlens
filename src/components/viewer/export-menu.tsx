"use client";
import { ArrowUpRight, Copy, Download } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { NoteList } from "@/components/ui/note-list";
import { t } from "@/i18n";
import { SendMenu, copy, fileName, save, toast } from "@/kit";
import { attempt } from "@/lib/attempt";
import type { JsonDocument } from "@/lib/document";
import { stem } from "@/lib/files";
import type { Delimiter } from "@/lib/json/csv";
import type { ExportFormat, Exported } from "@/lib/json/session";
import { useDocument, usePreferences } from "@/lib/use-document";
import type { Note } from "@/lib/json/notes";
import { countLabel } from "@/lib/words";
import type { Compared } from "./use-comparison";
import type { Check } from "./use-check";
import type { Converted } from "./use-conversion";
import type { TableData } from "./use-table";
import { ENDINGS, TYPES, outputName, type Conversion, type Named } from "./work";

// What leaves the workspace. Every tool has one main export, which Ctrl+S saves as well.

const blobOf = (text: string, ending: string) => new Blob([text], { type: TYPES[ending] ?? "text/plain" });
const saveText = (text: string, name: string, ending: string) => save(blobOf(text, ending), fileName(stem(name), ending, "document"));

/** Another notation may have no word for something. Whoever takes the text away hears about it. */
const sayNotes = (words: string, notes: readonly Note[]) => {
  if (notes.length) toast.info(words, { id: "notes", duration: 6000 + 3000 * notes.length, description: <NoteList notes={notes} className="note-lines" /> });
};

/** What a menu for exports looks like from the outside: always the same button at the same place. */
function Frame({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  return (
    <Menu
      label="Export"
      worded
      end
      disabled={disabled}
      className="btn main small roomy"
      button={
        <>
          <Download size={17} aria-hidden="true" />
          <span>Export</span>
        </>
      }
    >
      {children}
    </Menu>
  );
}

// ---- the open document ----

const RICH: Partial<Record<ExportFormat, string>> = { json: "json", min: "min.json", lines: "jsonl", yaml: "yaml", csv: "csv", types: "ts", schema: "schema.json" };
const FORMATS: readonly [ExportFormat, string, string][] = [
  ["json", "JSON", "Laid out with the indentation you chose"],
  ["min", "Minified JSON", "Everything on one line"],
  ["lines", "JSON Lines", "One item on each line"],
  ["yaml", "YAML", "For configuration files"],
  ["csv", "CSV", "For spreadsheets, a.b for nested keys"],
  ["types", "TypeScript", "Interfaces that describe the data"],
  ["schema", "JSON Schema", "Rules that the data follows"],
];

/** The document as it is, broken or not, the way it came. */
export function saveDocument(doc: JsonDocument): void {
  const { name } = doc.meta;
  if (!doc.text.trim()) {
    toast.info(t("Paste or open a document first."), { id: "trouble" });
    return;
  }
  const ending = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "json";
  save(new Blob([doc.fileText()], { type: ending === "jsonl" || ending === "ndjson" ? TYPES.jsonl : TYPES.json }), fileName(stem(name), ending, "document"));
}

export function DocumentExport({ doc }: { doc: JsonDocument }) {
  const { selection, name, summary, length } = useDocument(doc);
  const { indent } = usePreferences();
  const [part, setPart] = useState<"all" | "chosen">("all");
  const empty = !length;
  // One value on each line is no JSON document: apps that read JSON could do nothing with it.
  const sent = summary?.lines ? { name: fileName(stem(name), "jsonl", "document"), type: "text/plain" } : { name: fileName(stem(name), "json", "document"), type: TYPES.json };
  const broken = Boolean(summary?.faultCount);
  const chosen = part === "chosen" && selection !== null && selection.node > 0;
  const label = chosen ? (selection.name ?? String(selection.order)) : stem(name);

  const make = (format: ExportFormat): Promise<Exported> =>
    doc.engine.ask("export", { format, node: chosen ? selection.node : 0, options: { indent, sort: false, delimiter: ",", header: true, nested: true, rootName: "Root" } });
  const take = (format: ExportFormat) =>
    attempt(async () => {
      const { text, notes, empty: nothing } = await make(format);
      if (nothing) {
        toast.info(t("The array is empty, so there are no rows to write."), { id: "trouble" });
        return;
      }
      const ending = RICH[format] ?? "txt";
      const file = fileName(label, ending, "document");
      save(new Blob([text], { type: TYPES[ending] ?? (ending.endsWith("json") ? TYPES.json : "text/plain") }), file);
      sayNotes(t("Saved {name}", { name: file }), notes);
    });

  return (
    <Frame>
      <div className="menu-form">
        <label>
          <span>File name</span>
          <input className="field" translate="no" value={name} spellCheck={false} autoComplete="off" onChange={(event) => doc.rename(event.target.value)} />
        </label>
      </div>
      <MenuItem icon={<Download size={18} aria-hidden="true" />} keys="mod+s" more="Exactly the text you see" disabled={empty} onSelect={() => saveDocument(doc)}>
        Save the document
      </MenuItem>
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} disabled={empty} onSelect={() => void copy(doc.text, t("Document copied"))}>
        Copy the document
      </MenuItem>
      <hr />
      <p className="menu-title">Save as something else</p>
      <div className="menu-form">
        <div className="choice" role="group" aria-label="What to export">
          <button type="button" aria-pressed={!chosen} onClick={() => setPart("all")}>
            Everything
          </button>
          <button type="button" aria-pressed={chosen} disabled={!selection || selection.node === 0} onClick={() => setPart("chosen")}>
            Selected value
          </button>
        </div>
      </div>
      {empty || broken ? <p className="menu-note">{empty ? "Paste or open a document first." : "Mend the document first: only valid JSON can become something else."}</p> : null}
      {FORMATS.map(([format, title, about]) => (
        <MenuItem key={format} more={about} disabled={empty || broken} onSelect={() => void take(format)}>
          {title}
        </MenuItem>
      ))}
      {empty ? null : (
        <div className="menu-form">
          <SendMenu like={sent} make={() => [new File([doc.fileText()], sent.name, { type: sent.type })]} className="btn small" />
        </div>
      )}
    </Frame>
  );
}

// ---- a table ----

export const SEPARATORS: readonly [Delimiter, string][] = [
  [",", "Comma ,"],
  [";", "Semicolon ;"],
  ["\t", "Tab"],
  ["|", "Pipe |"],
];

export function saveTable(doc: JsonDocument, { info, hidden, name }: TableData, delimiter: Delimiter = ","): Promise<boolean> {
  return attempt(async () => {
    if (info) {
      const { text, notes } = await doc.engine.ask("tableText", { as: "csv", hidden, delimiter });
      saveText(text, name, "csv");
      sayNotes(t("Saved {name}", { name: fileName(stem(name), "csv", "document") }), notes);
    } else toast.info(doc.text.trim() ? t("There is no list in this document, so there is nothing to show as a table.") : t("Paste or open a document first."), { id: "trouble" });
  });
}

export function TableExport({ doc, table }: { doc: JsonDocument; table: TableData }) {
  const [delimiter, setDelimiter] = useState<Delimiter>(",");
  const { info, hidden, name } = table;
  const text = async (as: "csv" | "json" | "lines", separator = delimiter) => (await doc.engine.ask("tableText", { as, hidden, delimiter: separator })).text;
  return (
    <Frame disabled={!info}>
      <p className="menu-title">{countLabel(info?.rows ?? 0, "{count} row as you see it", "{count} rows as you see them")}</p>
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} more="Paste them into any spreadsheet" onSelect={() => void attempt(async () => copy(await text("csv", "\t"), t("Rows copied")))}>
        Copy the rows
      </MenuItem>
      <hr />
      <MenuItem icon={<Download size={18} aria-hidden="true" />} keys="mod+s" onSelect={() => void saveTable(doc, table, delimiter)}>
        CSV
      </MenuItem>
      <div className="menu-form">
        <label>
          <span>Separator</span>
          <select className="field" value={delimiter} onChange={(event) => setDelimiter(event.target.value as Delimiter)}>
            {SEPARATORS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <MenuItem onSelect={() => void attempt(async () => saveText(await text("json"), name, "json"))}>JSON</MenuItem>
      <MenuItem onSelect={() => void attempt(async () => saveText(await text("lines"), name, "jsonl"))}>JSON Lines</MenuItem>
    </Frame>
  );
}

// ---- a comparison ----

const takePatch = ({ patch, outcome }: Compared, take: (text: string) => unknown) =>
  attempt(async () => {
    const text = await patch();
    if (text !== null) await take(text);
    else toast.info(outcome ? t("Mend the marked side first: only valid JSON can be compared.") : t("Paste, open or drop two documents. Their differences appear here."), { id: "trouble" });
  });
export const savePatch = (compared: Compared) => takePatch(compared, (text) => save(blobOf(text, "json"), "changes.patch.json"));
export const copyPatch = (compared: Compared) => takePatch(compared, (text) => copy(text, t("JSON Patch copied")));

export function PatchExport({ compared }: { compared: Compared }) {
  const { outcome } = compared;
  const ready = outcome !== null && !outcome.errors[0] && !outcome.errors[1];
  return (
    <Frame disabled={!ready}>
      <MenuItem icon={<Download size={18} aria-hidden="true" />} keys="mod+s" more="The steps from the original to the changed document" onSelect={() => void savePatch(compared)}>
        JSON Patch
      </MenuItem>
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} onSelect={() => void copyPatch(compared)}>
        Copy as JSON Patch
      </MenuItem>
    </Frame>
  );
}

// ---- a conversion ----

const takeConverted = ({ finish }: Converted, take: (text: string) => unknown) =>
  attempt(async () => {
    const output = await finish();
    if (output?.text) await take(output.text);
    else toast.info(output?.empty ? t("The array is empty, so there are no rows to write.") : t("There is no result yet. Look at the input first."), { id: "trouble" });
  });
export const saveConverted = (conversion: Conversion, converted: Converted) => takeConverted(converted, (text) => saveText(text, outputName(conversion), ENDINGS[conversion.to]));
export const copyConverted = (converted: Converted) => takeConverted(converted, (text) => copy(text, t("Result copied")));
export const openConverted = (conversion: Conversion, converted: Converted, open: (what: Named) => void) => takeConverted(converted, (text) => open({ name: outputName(conversion), text }));

export function ConvertExport({ conversion, converted, onOpen }: { conversion: Conversion; converted: Converted; onOpen: (what: Named) => void }) {
  const { output } = converted;
  const { to } = conversion;
  const name = fileName(stem(outputName(conversion)), ENDINGS[to], "converted");
  return (
    <Frame disabled={!output?.text}>
      <MenuItem icon={<Download size={18} aria-hidden="true" />} keys="mod+s" more={<span data-user-content="">{name}</span>} onSelect={() => void saveConverted(conversion, converted)}>
        Save the result
      </MenuItem>
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} onSelect={() => void copyConverted(converted)}>
        Copy the result
      </MenuItem>
      {to === "json" || to === "lines" ? (
        <MenuItem icon={<ArrowUpRight size={18} aria-hidden="true" />} onSelect={() => void openConverted(conversion, converted, onOpen)}>
          Open in Inspect
        </MenuItem>
      ) : null}
    </Frame>
  );
}

// ---- a schema ----

export function saveSchema(schema: Named): void {
  if (schema.text.trim()) save(blobOf(schema.text, "json"), fileName(stem(schema.name).replace(/\.schema$/i, ""), "schema.json", "document"));
}

export function SchemaExport({ schema, check, lines }: { schema: Named; check: Check; lines: () => string }) {
  const faults = check.report?.faults.length ?? 0;
  return (
    <Frame disabled={!schema.text.trim()}>
      <MenuItem icon={<Download size={18} aria-hidden="true" />} keys="mod+s" onSelect={() => saveSchema(schema)}>
        Save the schema
      </MenuItem>
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} onSelect={() => void copy(schema.text, t("Schema copied"))}>
        Copy the schema
      </MenuItem>
      <hr />
      <MenuItem icon={<Copy size={18} aria-hidden="true" />} disabled={!faults} more={faults ? undefined : t("The document fits, so there are no faults to list.")} onSelect={() => void copy(lines(), t("List of faults copied"))}>
        Copy the list of faults
      </MenuItem>
    </Frame>
  );
}


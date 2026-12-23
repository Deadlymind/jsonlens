import { sayRead } from "@/components/ui/say-read";
import { t } from "@/i18n";
import { copy, toast } from "@/kit";
import { attempt } from "@/lib/attempt";
import type { JsonDocument, Origin } from "@/lib/document";
import { NOTATIONS, type Notation } from "@/lib/files";
import { asJson } from "@/lib/incoming";
import { toDotPath, toJsonPath, toPointer } from "@/lib/json/paths";
import { ARRAY, NUMBER } from "@/lib/json/scan";
import { typedOver } from "@/lib/json/typed";
import type { Indent } from "@/lib/json/write";
import { pathLabel } from "@/lib/words";
import type { Desk } from "./desk";

// Everything that can be done with the selected value or the whole text, for buttons, menus, keys and the palette alike.

/** Say what happened, with the way back. The message goes with the next change. */
export function sayWithUndo(doc: JsonDocument, text: string): void {
  toast.info(text, { id: "change", action: { label: t("Undo"), onClick: () => void doc.undo() } });
}

export function undo(doc: JsonDocument): void {
  const label = doc.undo();
  if (label !== t("Typing")) toast.info(label === null ? t("There is nothing to undo.") : t("Undone: {what}", { what: label }), { id: "change", duration: 2400 });
}

export function redo(doc: JsonDocument): void {
  const label = doc.redo();
  if (label !== t("Typing")) toast.info(label === null ? t("There is nothing to redo.") : t("Done again: {what}", { what: label }), { id: "change", duration: 2400 });
}

// ---- the selected value ----

export async function removeValue(doc: JsonDocument, origin: Origin): Promise<void> {
  const { selection } = doc.snapshot();
  if (!selection) return;
  const name = pathLabel(selection.path);
  const label = t("Remove {name}", { name });
  if (await attempt(() => doc.edit((node) => ({ do: "remove", nodes: [node] }), { origin, label }))) sayWithUndo(doc, t("Removed {name}", { name }));
}

export const duplicateValue = (doc: JsonDocument, origin: Origin) => attempt(() => doc.edit((node) => ({ do: "duplicate", node }), { origin, label: t("Duplicate a value") }));

export async function moveValue(doc: JsonDocument, by: -1 | 1, origin: Origin): Promise<void> {
  const { selection } = doc.snapshot();
  if (!selection) return;
  const to = selection.order + by;
  if (selection.inside >= 0 && to >= 0 && to < selection.siblings) await attempt(() => doc.edit((node) => ({ do: "move", node, to }), { origin, label: t("Move a value") }));
}

/** What was typed over the selected value, in the tree or in the table. */
export async function typeOver(doc: JsonDocument, typed: string, origin: Origin): Promise<void> {
  const { selection } = doc.snapshot();
  if (!selection) return;
  const value = typedOver(typed, selection);
  if (value === selection.raw) return;
  const name = pathLabel(selection.path);
  const done = await attempt(() => doc.edit((node) => ({ do: "set", node, value }), { origin, label: t("Change {name}", { name }) }));
  // 1,5 is no number in JSON. Whoever wanted one has to hear that it is a text now.
  if (done && selection.kind === NUMBER && value[0] === '"' && typed.trim()[0] !== '"') sayWithUndo(doc, t("{name} is a text now, not a number. JSON writes a number like 1.5 or -20.", { name }));
}

export async function renameValue(doc: JsonDocument, name: string, origin: Origin): Promise<void> {
  const { selection } = doc.snapshot();
  if (selection && selection.name !== name) await attempt(() => doc.edit((node) => ({ do: "rename", node, name }), { origin, label: t("Rename {name}", { name: pathLabel(selection.path) }) }));
}

/** A new value goes into the selected object or list, or right behind the selected value. */
export function addValue({ doc, askValue }: Desk): void {
  const { selection } = doc.snapshot();
  if (!selection) return;
  if (selection.kind <= ARRAY) {
    askValue({ do: "add", parent: selection, at: selection.count });
    return;
  }
  const parent = selection.trail.at(-2);
  if (!parent) {
    toast.info(t("Only objects and lists can hold other values."), { id: "trouble" });
    return;
  }
  void doc.engine.ask("detail", { node: parent.node }).then((detail) => {
    if (detail) askValue({ do: "add", parent: detail, at: selection.order + 1 });
  });
}

/** Open the dialog with the whole value. Long texts and branches are only written out for this. */
export async function changeValue({ doc, askValue }: Desk): Promise<void> {
  const { selection } = doc.snapshot();
  if (!selection) return;
  await attempt(async () => {
    const content = await doc.engine.ask("raw", { node: selection.node });
    if (content.length > 2_000_000) toast.info(t("This value is too long for a dialog. Change it in the text."), { id: "trouble" });
    else askValue({ do: "change", detail: selection, content });
  });
}

export async function copyValue(doc: JsonDocument): Promise<void> {
  const { selection } = doc.snapshot();
  if (!selection) return;
  await attempt(async () => copy(await doc.engine.ask("raw", { node: selection.node }), t("Value copied")));
}
const PATHS = { path: toDotPath, jsonpath: toJsonPath, pointer: toPointer } as const;

export function copyPath(doc: JsonDocument, as: keyof typeof PATHS): void {
  const { selection } = doc.snapshot();
  if (!selection) return;
  const text = PATHS[as](selection.path);
  if (text) void copy(text, as === "path" ? t("Path copied") : as === "jsonpath" ? t("JSONPath copied") : t("JSON Pointer copied"));
  else toast.info(t("The path of the whole document is empty."), { id: "copied" });
}

// ---- the whole text ----

export async function layOut(doc: JsonDocument, indent: Indent, sort = false): Promise<void> {
  const label = sort ? t("Keys sorted") : indent === "min" ? t("Minified") : t("Formatted");
  await attempt(async () => {
    if (await doc.reformat(indent, sort, label)) sayWithUndo(doc, label);
    else toast.info(t("Nothing to do: the document already looks like that."), { id: "change", duration: 2400 });
  });
}

export async function relist(doc: JsonDocument, to: "lines" | "list"): Promise<void> {
  const label = to === "lines" ? t("One item on each line") : t("Lines put into one list");
  if (await attempt(() => doc.relist(to, label))) sayWithUndo(doc, label);
}

/** The open text is not JSON at all: read it as what it is. */
export async function readAs(doc: JsonDocument, notation: Notation): Promise<void> {
  const { text } = doc;
  const { name } = doc.meta;
  await attempt(async () => {
    const read = await asJson({ name, text, notation, guessed: false });
    if (doc.text !== text) return;
    const label = t("Read as {format}", { format: NOTATIONS[notation] });
    doc.apply([{ from: 0, to: text.length, insert: read.text }], { origin: "tool", label, select: 0, meta: { hint: "json", name: read.name } });
    sayWithUndo(doc, label);
    if (read.notes.length) sayRead({ name }, read);
  });
}

export async function escapeText(doc: JsonDocument, how: "escape" | "unescape"): Promise<void> {
  const label = how === "escape" ? t("Escaped as a JSON string") : t("Unescaped");
  await attempt(async () => {
    const text = await doc.engine.ask("wrap", { how });
    doc.apply([{ from: 0, to: doc.text.length, insert: text }], { origin: "tool", label, select: 0, meta: { hint: "auto" } });
    sayWithUndo(doc, label);
  });
}

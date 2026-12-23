import type { Patch } from "./patches";
import { SaidError } from "./said";
import { ARRAY, OBJECT, childrenOf, entryStart, nameEnd, nameOf, scan, type DocIndex } from "./scan";
import { StringSink, writeJson } from "./write";

/** A change to the document, made in the tree or the table. */
export type Edit =
  /** Replace a value. `value` is JSON text. */
  | { do: "set"; node: number; value: string }
  | { do: "rename"; node: number; name: string }
  /** Both at once. */
  | { do: "change"; node: number; name: string | null; value: string }
  | { do: "remove"; nodes: number[] }
  /** Put a value into a container, before the child that is at this position now. */
  | { do: "add"; parent: number; at: number; name: string | null; value: string }
  /** Give a value another position among its siblings. */
  | { do: "move"; node: number; to: number }
  | { do: "duplicate"; node: number };

export interface Plan {
  patches: Patch[];
  /** Where the entry to select starts in the changed text. */
  select: number;
  /** Pieces of the old text that only changed places, so that what was open in the tree can stay open. */
  carried?: { from: number; to: number; at: number }[];
}

export class EditError extends SaidError {}

const NAME_TAKEN = "This object already has a value with that name.";

/** Leading spaces and tabs of the line that holds an offset. */
function indentAt(text: string, offset: number): string {
  const line = text.lastIndexOf("\n", offset - 1) + 1;
  let end = line;
  while (text[end] === " " || text[end] === "\t") end++;
  return text.slice(line, end);
}

/** The spacing in front of an entry, up to the comma or bracket before it. */
function gapBefore(doc: DocIndex, node: number): string {
  const start = entryStart(doc, node);
  let from = start;
  while (from > 0 && " \t\r\n".includes(doc.text[from - 1])) from--;
  return doc.text.slice(from, start);
}

interface Spacing {
  /** Between a comma and the next entry of this container. */
  gap: string;
  /** One level of indentation, or "" when the document has no line breaks. */
  unit: string;
  /** Whether a space follows a colon. */
  airy: boolean;
}

/** One level of indentation, as the document does it. Two spaces when it does not say. */
export function indentUnit(doc: DocIndex): string {
  if (!doc.text.includes("\n")) return "";
  if (doc.lines) return "";
  for (let node = 1; node < doc.length; node++) {
    if (doc.order[node] !== 0) continue;
    const gap = gapBefore(doc, node);
    const line = gap.lastIndexOf("\n");
    if (line < 0) continue;
    const outer = indentAt(doc.text, entryStart(doc, doc.parent[node]));
    const inner = gap.slice(line + 1);
    if (inner.length > outer.length && inner.startsWith(outer)) return inner.slice(outer.length);
  }
  return "  ";
}

function spacingOf(doc: DocIndex, parent: number): Spacing {
  const unit = indentUnit(doc);
  const colon = doc.text.indexOf('":');
  const airy = unit !== "" || (colon >= 0 ? doc.text[colon + 2] === " " : /, /.test(doc.text.slice(0, 2000)));
  const first = parent + 1;
  if (doc.count[parent] > 1) return { gap: gapBefore(doc, first + doc.size[first]), unit, airy };
  if (doc.count[parent] === 1 && gapBefore(doc, first).includes("\n")) return { gap: gapBefore(doc, first), unit, airy };
  return { gap: airy ? " " : "", unit, airy };
}

/** A value as it should be written at this place: on one line among short ones, indented where others are. */
function fitted(value: string, unit: string, base: string, oneLine: boolean, airy: boolean): string {
  const text = value.trim();
  const doc = scan(text);
  const [fault] = doc.faults;
  if (fault) throw new EditError(fault.said.key, fault.said.vars);
  if (doc.kind[0] > ARRAY || doc.count[0] === 0) return doc.kind[0] > ARRAY ? text : doc.kind[0] === OBJECT ? "{}" : "[]";
  const sink = new StringSink();
  if (oneLine || unit === "") writeJson(doc, 0, airy ? { indent: " ", width: Number.MAX_SAFE_INTEGER } : { indent: "", width: 0 }, sink);
  else writeJson(doc, 0, { indent: unit, width: 0 }, sink, base);
  return sink.toString();
}

const siblingNamed = (doc: DocIndex, parent: number, name: string, except = -1) => childrenOf(doc, parent).some((child) => child !== except && nameOf(doc, child) === name);

/** A name that this object does not use yet: size, size_2, size_3. */
export function freeName(doc: DocIndex, parent: number, wanted: string): string {
  const taken = new Set(childrenOf(doc, parent).map((child) => nameOf(doc, child)));
  if (!taken.has(wanted)) return wanted;
  const stem = wanted.replace(/_\d+$/, "");
  let n = 2;
  while (taken.has(`${stem}_${n}`)) n++;
  return `${stem}_${n}`;
}

/** Work out how the text has to change. Everything around the change keeps its spacing. */
export function planEdit(doc: DocIndex, edit: Edit): Plan {
  switch (edit.do) {
    case "set":
      return planSet(doc, edit.node, edit.value);
    case "rename":
      return planRename(doc, edit.node, edit.name);
    case "change": {
      const { patches, select } = planSet(doc, edit.node, edit.value);
      if (edit.name === null || edit.name === nameOf(doc, edit.node)) return { patches, select };
      const renamed = planRename(doc, edit.node, edit.name);
      return { patches: [...renamed.patches, ...patches], select: renamed.select };
    }
    case "remove":
      return planRemove(doc, edit.nodes);
    case "add":
      return planAdd(doc, edit.parent, edit.at, edit.name, edit.value);
    case "move":
      return planMove(doc, edit.node, edit.to);
    case "duplicate":
      return planDuplicate(doc, edit.node);
  }
}

function planSet(doc: DocIndex, node: number, value: string): Plan {
  if (doc.lines && node === 0) throw new EditError("Change one line at a time in a JSON Lines document.");
  const parent = doc.parent[node];
  const inLine = parent >= 0 && !(doc.lines && parent === 0) && !gapBefore(doc, node).includes("\n") && doc.count[parent] > 1;
  const { unit, airy } = parent >= 0 ? spacingOf(doc, parent) : { unit: indentUnit(doc) || (doc.kind[0] > ARRAY ? "  " : ""), airy: true };
  const insert = fitted(value, unit, indentAt(doc.text, entryStart(doc, node)), inLine || doc.lines, airy);
  return { patches: [{ from: doc.start[node], to: doc.end[node], insert }], select: entryStart(doc, node) };
}

function planRename(doc: DocIndex, node: number, name: string): Plan {
  const from = doc.name[node];
  if (from < 0) throw new EditError("Only values inside an object have a name.");
  if (siblingNamed(doc, doc.parent[node], name, node)) throw new EditError(NAME_TAKEN);
  return { patches: [{ from, to: nameEnd(doc, node), insert: JSON.stringify(name) }], select: from };
}

function planRemove(doc: DocIndex, nodes: number[]): Plan {
  // A value goes together with the branch around it: only the outermost ones count.
  const wanted = [...new Set(nodes)].sort((a, b) => a - b);
  const outer: number[] = [];
  let stop = -1;
  for (const node of wanted) {
    if (node < stop) continue;
    outer.push(node);
    stop = node + doc.size[node];
  }
  if (!outer.length) return { patches: [], select: 0 };
  if (outer[0] === 0) throw new EditError("This is the whole document. Clear it instead.");
  const gone = new Set(outer);
  const patches: Patch[] = [];
  let select = -1;
  const parents = [...new Set(outer.map((node) => doc.parent[node]))];
  for (const parent of parents) {
    const children = childrenOf(doc, parent);
    for (let k = 0; k < children.length; k++) {
      if (!gone.has(children[k])) continue;
      let last = k;
      while (last + 1 < children.length && gone.has(children[last + 1])) last++;
      const before = k > 0 ? children[k - 1] : -1;
      const after = children[last + 1] ?? -1;
      if (after >= 0) patches.push({ from: entryStart(doc, children[k]), to: entryStart(doc, after), insert: "" });
      else if (before >= 0) patches.push({ from: doc.end[before], to: doc.end[children[last]], insert: "" });
      else if (doc.lines && parent === 0) patches.push({ from: 0, to: doc.text.length, insert: "" });
      else patches.push({ from: doc.start[parent] + 1, to: doc.end[parent] - 1, insert: "" });
      if (select < 0) select = after >= 0 ? entryStart(doc, children[k]) : before >= 0 ? entryStart(doc, before) : entryStart(doc, parent);
      k = last;
    }
  }
  patches.sort((a, b) => a.from - b.from);
  return { patches, select };
}

function planAdd(doc: DocIndex, parent: number, position: number, name: string | null, value: string): Plan {
  const kind = doc.kind[parent];
  if (kind > ARRAY) throw new EditError("Only objects and lists can hold other values.");
  if (kind === OBJECT && name === null) throw new EditError("A value inside an object needs a name.");
  if (kind === OBJECT && siblingNamed(doc, parent, name as string)) throw new EditError(NAME_TAKEN);
  const count = doc.count[parent];
  const at = Math.max(0, Math.min(position, count));

  if (doc.lines && parent === 0) {
    const line = fitted(value, "", "", true, false);
    if (at < count) {
      const from = entryStart(doc, childrenOf(doc, 0)[at]);
      return { patches: [{ from, to: from, insert: `${line}\n` }], select: from };
    }
    const from = count ? doc.end[childrenOf(doc, 0)[count - 1]] : doc.text.length;
    return { patches: [{ from, to: from, insert: count ? `\n${line}` : line }], select: from + (count ? 1 : 0) };
  }

  const { gap, unit, airy } = spacingOf(doc, parent);
  const label = kind === OBJECT ? `${JSON.stringify(name)}:${airy ? " " : ""}` : "";
  if (count === 0) {
    const outer = indentAt(doc.text, entryStart(doc, parent));
    const inner = outer + unit;
    // An empty container on a line of a formatted document opens up. In a minified one it does not.
    const oneLine = unit === "";
    const text = label + fitted(value, unit, inner, oneLine, airy);
    const lead = oneLine ? "" : `\n${inner}`;
    const from = doc.start[parent] + 1;
    return { patches: [{ from, to: doc.end[parent] - 1, insert: lead + text + (oneLine ? "" : `\n${outer}`) }], select: from + lead.length };
  }
  const broken = gap.includes("\n");
  const text = label + fitted(value, unit, gap.slice(gap.lastIndexOf("\n") + 1), !broken, airy);
  const children = childrenOf(doc, parent);
  if (at < count) {
    const from = entryStart(doc, children[at]);
    return { patches: [{ from, to: from, insert: `${text},${gap}` }], select: from };
  }
  const from = doc.end[children[count - 1]];
  return { patches: [{ from, to: from, insert: `,${gap}${text}` }], select: from + 1 + gap.length };
}

function planMove(doc: DocIndex, node: number, position: number): Plan {
  const parent = doc.parent[node];
  if (parent < 0) throw new EditError("The document itself has no place to move to.");
  const from = doc.order[node];
  const to = Math.max(0, Math.min(position, doc.count[parent] - 1));
  const own = entryStart(doc, node);
  if (from === to) return { patches: [], select: own };
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const part = childrenOf(doc, parent).slice(low, high + 1);
  const order = [...part];
  order.splice(from - low, 1);
  order.splice(to - low, 0, node);
  // The entries change places, the commas and the spacing between them stay where they are.
  const start = entryStart(doc, part[0]);
  let at = start;
  let select = start;
  const pieces: string[] = [];
  const carried: Plan["carried"] = [];
  order.forEach((entry, k) => {
    const begin = entryStart(doc, entry);
    const end = doc.end[entry];
    if (entry === node) select = at;
    carried.push({ from: begin, to: end, at });
    pieces.push(doc.text.slice(begin, end));
    at += end - begin;
    if (k < part.length - 1) {
      const between = doc.text.slice(doc.end[part[k]], entryStart(doc, part[k + 1]));
      pieces.push(between);
      at += between.length;
    }
  });
  return { patches: [{ from: start, to: doc.end[part[part.length - 1]], insert: pieces.join("") }], select, carried };
}

function planDuplicate(doc: DocIndex, node: number): Plan {
  const parent = doc.parent[node];
  if (parent < 0) throw new EditError("The document itself cannot be doubled.");
  const end = doc.end[node];
  if (doc.lines && parent === 0) return { patches: [{ from: end, to: end, insert: `\n${doc.text.slice(doc.start[node], end)}` }], select: end + 1 };
  const { gap, airy } = spacingOf(doc, parent);
  const name = nameOf(doc, node);
  const label = name === null ? "" : `${JSON.stringify(freeName(doc, parent, name))}:${airy ? " " : ""}`;
  return { patches: [{ from: end, to: end, insert: `,${gap}${label}${doc.text.slice(doc.start[node], end)}` }], select: end + 1 + gap.length };
}

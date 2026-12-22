import { ARRAY, NULL, NUMBER, OBJECT, TEXT, nameOf, type DocIndex } from "./scan";
import { StringSink, type Sink, type Tone } from "./write";

/** What has been seen at one place of the document, however often. */
interface Shape {
  text: boolean;
  number: boolean;
  bool: boolean;
  none: boolean;
  /** What lists at this place contain. */
  items: Shape | null;
  /** Objects at this place. */
  members: Map<string, { shape: Shape; seen: number; node: number }> | null;
  objects: number;
}

const newShape = (): Shape => ({ text: false, number: false, bool: false, none: false, items: null, members: null, objects: 0 });

function look(doc: DocIndex, node: number, shape: Shape) {
  const kind = doc.kind[node];
  const stop = node + doc.size[node];
  if (kind === OBJECT) {
    shape.objects++;
    shape.members ??= new Map();
    // A name that occurs twice in one object is still one member.
    const once = new Set<string>();
    for (let child = node + 1; child < stop; child += doc.size[child]) {
      const name = nameOf(doc, child) as string;
      let member = shape.members.get(name);
      if (!member) {
        member = { shape: newShape(), seen: 0, node: child };
        shape.members.set(name, member);
      }
      if (!once.has(name)) member.seen++;
      once.add(name);
      look(doc, child, member.shape);
    }
  } else if (kind === ARRAY) {
    shape.items ??= newShape();
    for (let child = node + 1; child < stop; child += doc.size[child]) look(doc, child, shape.items);
  } else if (kind === TEXT) shape.text = true;
  else if (kind === NUMBER) shape.number = true;
  else if (kind === NULL) shape.none = true;
  else shape.bool = true;
}

/** Names that mean something else in TypeScript already. */
const TAKEN = new Set(
  "Array Boolean Date Error Function Map Number Object Omit Partial Pick Promise Readonly Record RegExp Required Set String Symbol Exclude Extract NonNullable ReturnType Uppercase Lowercase Capitalize".split(" "),
);

function pascal(name: string): string {
  const parts = name.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let out = parts.map((part) => part[0].toUpperCase() + part.slice(1)).join("");
  if (!out) out = "Item";
  if (/^\p{N}/u.test(out)) out = `T${out}`;
  return TAKEN.has(out) ? `${out}Type` : out;
}

function singular(name: string): string {
  if (/ies$/i.test(name) && name.length > 4) return `${name.slice(0, -3)}y`;
  if (/(ses|xes|zes|ches|shes)$/i.test(name)) return name.slice(0, -2);
  if (/s$/i.test(name) && !/ss$/i.test(name) && name.length > 2) return name.slice(0, -1);
  return name;
}

const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

interface Word {
  text: string;
  tone: Tone;
}
interface Member {
  name: string;
  optional: boolean;
  type: Word[];
  node: number;
}

/** Describe a document with TypeScript interfaces. Items of a list are merged; what some lack becomes optional. */
export function writeTypes(doc: DocIndex, rootName: string, sink: Sink): void {
  const root = newShape();
  look(doc, 0, root);
  const declared = new Map<string, { body: string; members: Member[] }>();
  const byBody = new Map<string, string>();
  const order: string[] = [];
  const say = (type: Word[]) => type.map((word) => word.text).join("");

  const declare = (hint: string, members: Member[], at: number): string => {
    const body = members.map((member) => `${member.name}${member.optional ? "?" : ""}: ${say(member.type)}`).join("\n");
    const same = byBody.get(body);
    if (same && same.replace(/\d+$/, "") === hint) return same;
    let name = hint;
    for (let n = 2; declared.has(name); n++) name = `${hint}${n}`;
    declared.set(name, { body, members });
    byBody.set(body, name);
    // Before the interfaces found inside it, so that a parent comes first.
    order.splice(at, 0, name);
    return name;
  };

  const union = (shape: Shape, hint: string): Word[] => {
    const parts: Word[][] = [];
    if (shape.text) parts.push([{ text: "string", tone: "text" }]);
    if (shape.number) parts.push([{ text: "number", tone: "number" }]);
    if (shape.bool) parts.push([{ text: "boolean", tone: "bool" }]);
    if (shape.members) parts.push([{ text: object(shape, hint), tone: "name" }]);
    if (shape.items) {
      const inner = union(shape.items, singular(hint));
      const several = inner.some((word) => word.text === " | ");
      parts.push([...(several ? [{ text: "(", tone: "mark" } as Word] : []), ...inner, { text: several ? ")[]" : "[]", tone: "mark" }]);
    }
    // Null last, so that a union reads naturally.
    if (shape.none) parts.push([{ text: "null", tone: "null" }]);
    if (!parts.length) return [{ text: "unknown", tone: "mark" }];
    return parts.flatMap((part, k) => (k ? [{ text: " | ", tone: "mark" } as Word, ...part] : part));
  };

  const object = (shape: Shape, hint: string): string => {
    if (!shape.members?.size) return "Record<string, unknown>";
    const at = order.length;
    const members = [...shape.members].map(([name, member]): Member => ({
      name: IDENTIFIER.test(name) ? name : JSON.stringify(name),
      optional: member.seen < shape.objects,
      type: union(member.shape, pascal(name)),
      node: member.node,
    }));
    return declare(pascal(hint), members, at);
  };

  const name = rootName.trim() || "Root";
  const onlyObject = root.members !== null && root.members.size > 0;
  const type = union(root, root.items ? `${name}Items` : name);
  let first = true;
  const paragraph = () => {
    if (!first) {
      sink.newline("");
      sink.newline("");
    }
    first = false;
  };
  if (!onlyObject) {
    paragraph();
    sink.add(`export type ${pascal(name)} = `, "mark", 0);
    for (const word of type) sink.add(word.text, word.tone, 0);
    sink.add(";", "mark", 0);
  }
  for (const key of order) {
    paragraph();
    sink.add("export interface ", "mark", -1);
    sink.add(key, "name", -1);
    sink.add(" {", "mark", -1);
    for (const member of declared.get(key)?.members ?? []) {
      sink.newline("  ");
      sink.add(member.name, "name", member.node);
      sink.add(member.optional ? "?: " : ": ", "mark", member.node);
      for (const word of member.type) sink.add(word.text, word.tone, member.node);
      sink.add(";", "mark", member.node);
    }
    sink.newline("");
    sink.add("}", "mark", -1);
  }
}

export function toTypes(doc: DocIndex, rootName = "Root"): string {
  const sink = new StringSink();
  writeTypes(doc, rootName, sink);
  return `${sink.toString()}\n`;
}

import { toJsonPath } from "./paths";
import { ARRAY, FALSE, NUMBER, OBJECT, TEXT, TRUE, childrenOf, nameOf, pathOf, textOf, type DocIndex } from "./scan";
import { tablesIn } from "./table";

/** A JSONPath together with what it asks for. */
export interface Suggestion {
  typed: string;
  asks: "whole" | "top" | "anywhere" | "each" | "first" | "last" | "number" | "deep" | "pattern" | "function";
  /** The name it is about. */
  name: string;
}

/** A member as it is written behind a path or an @. */
const member = (name: string) => toJsonPath([name]).slice(1);

/** Members of the first items, by name: the values they have. */
function membersOf(doc: DocIndex, items: readonly number[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const item of items) {
    for (const child of childrenOf(doc, item)) {
      const name = nameOf(doc, child) as string;
      const list = out.get(name);
      if (list) list.push(child);
      else out.set(name, [child]);
    }
  }
  return out;
}

/** Questions that really find something in this document, from simple to clever. */
export function suggestPaths(doc: DocIndex): Suggestion[] {
  if (!doc.length) return [];
  const out: Suggestion[] = [{ typed: "$", asks: "whole", name: "" }];
  if (doc.kind[0] > ARRAY || !doc.count[0]) return out;
  out.push({ typed: "$.*", asks: "top", name: "" });
  const list = tablesIn(doc).find((node) => doc.kind[node] === ARRAY && doc.kind[node + 1] === OBJECT);
  if (list === undefined) {
    const name = doc.kind[0] === OBJECT ? nameOf(doc, 1) : null;
    if (name !== null) out.push({ typed: `$..${member(name).replace(/^\./, "")}`, asks: "anywhere", name });
    return out;
  }
  const path = toJsonPath(pathOf(doc, list));
  const items: number[] = [];
  for (let k = 0, child = list + 1; k < Math.min(60, doc.count[list]); k++, child += doc.size[child]) if (doc.kind[child] === OBJECT) items.push(child);
  const members = [...membersOf(doc, items)];
  const all = (kinds: readonly number[]) => members.filter(([, nodes]) => nodes.length > 1 && nodes.every((node) => kinds.includes(doc.kind[node])));

  const words = all([TEXT]).filter(([, nodes]) => nodes.every((node) => doc.end[node] - doc.start[node] < 200));
  const title = words.find(([name]) => /^(name|title|label)$/i.test(name)) ?? words[0] ?? members[0];
  if (title) {
    const [name] = title;
    out.push({ typed: `$..${member(name).replace(/^\./, "")}`, asks: "anywhere", name });
    out.push({ typed: `${path}[*]${member(name)}`, asks: "each", name });
  }
  out.push({ typed: `${path}[0]`, asks: "first", name: "" }, { typed: `${path}[-1:]`, asks: "last", name: "" });

  for (const [name, nodes] of all([NUMBER])) {
    // The middle one of the values that occur, so that some are above it and some are not.
    const values = [...new Set(nodes.map((node) => doc.text.slice(doc.start[node], doc.end[node])))].sort((a, b) => Number(a) - Number(b));
    if (values.length < 2 || /^id$|_id$|Id$/.test(name)) continue;
    out.push({ typed: `${path}[?@${member(name)} > ${values[(values.length - 1) >> 1]}]`, asks: "number", name });
    break;
  }
  const [yes] = all([TRUE, FALSE]).filter(([, nodes]) => nodes.some((node) => doc.kind[node] === TRUE));
  if (yes) out.push({ typed: `$..[?@${member(yes[0])} == true]`, asks: "deep", name: yes[0] });
  if (words.length && title && words.includes(title)) {
    const [name, nodes] = title;
    const texts = nodes.map((node) => textOf(doc, node));
    const letter = /^\p{L}/u.exec(texts[0])?.[0];
    if (letter) out.push({ typed: `${path}[?@${member(name)} =~ /^${letter}/]`, asks: "pattern", name });
    const lengths = [...new Set(texts.map((text) => [...text].length))].sort((a, b) => a - b);
    if (lengths.length > 1) out.push({ typed: `${path}[?length(@${member(name)}) > ${lengths[(lengths.length - 1) >> 1]}]${member(name)}`, asks: "function", name });
  }
  return out;
}

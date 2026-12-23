import { isAlias, isCollection, isMap, isNode, isPair, isScalar, isSeq, parseAllDocuments, type Alias, type Node, type ParsedNode, type Scalar, type YAMLMap } from "yaml";
import { ForeignError, JSON_NUMBER } from "./csv";
import { Notes } from "./notes";
import type { Said } from "./said";
import { locate } from "./scan";

export { ForeignError, csvToJson, type CsvReading } from "./csv";

const CORE = "tag:yaml.org,2002:";
/** Tags that only say what JSON says as well. */
const PLAIN_TAGS = new Set(["!", ...["str", "int", "float", "bool", "null", "map", "seq", "merge"].map((name) => CORE + name)]);
const TOO_LARGE = "This document is too large or too deeply nested for the browser to process.";
const TWICE = "YAML keys must be unique";
const CIRCLE = 'The anchor "{token}" is used inside its own value. JSON cannot hold that.';
/** A few lines with anchors can stand for more than any computer holds: so many values more than there are in the text. */
const MORE_VALUES = 1_000_000;
const MOST_LETTERS = 400_000_000;

interface Entry {
  /** Tells 1 and "1" apart, which are two names in YAML. */
  id: string;
  name: string;
  value: unknown;
}

/** Writes the nodes of YAML documents as JSON. Numbers are copied as they are written, nothing goes through a rounding. */
class YamlReader {
  private out: string[] = [];
  private letters = 0;
  private values = 0;
  private limit = MORE_VALUES;
  private targets = new Map<Alias, Node>();
  /** The values around the present one: an alias to one of them would never end. */
  private around = new Set<Node>();
  private loose = 0;

  constructor(
    private text: string,
    private notes: Notes,
  ) {}

  private fail(said: Said, node?: unknown): never {
    const offset = isNode(node) ? node.range?.[0] : undefined;
    const place = offset === undefined ? undefined : locate(this.text, offset);
    throw new ForeignError(said, place?.line, place?.column);
  }

  read(documents: readonly { contents: ParsedNode | null; comment: string | null; commentBefore: string | null }[]): string {
    for (const { contents, comment, commentBefore } of documents) {
      if (comment || commentBefore) this.comment();
      this.prepare(contents, new Map());
    }
    const several = documents.length > 1;
    if (several) {
      this.notes.add("documents", "", "", documents.length);
      this.put("[");
    }
    documents.forEach(({ contents }, k) => {
      if (k) this.put(",");
      this.write(contents);
    });
    if (several) this.put("]");
    return this.out.join("");
  }

  private commented = false;
  private comment() {
    if (!this.commented) this.notes.add("comments");
    this.commented = true;
  }

  /** Reading order counts here: an alias means the last anchor of its name before it. */
  private prepare(node: unknown, anchors: Map<string, Node>): void {
    if (isPair(node)) {
      this.prepare(node.key, anchors);
      this.prepare(node.value, anchors);
      return;
    }
    if (!isNode(node)) return;
    this.limit += 10;
    if (node.comment || node.commentBefore) this.comment();
    if (isAlias(node)) {
      const target = anchors.get(node.source);
      if (!target) this.fail({ key: "Unresolved alias (the anchor must be set before the alias): {token}", vars: { token: node.source } }, node);
      this.targets.set(node, target);
      return;
    }
    if ("anchor" in node && node.anchor) anchors.set(node.anchor, node);
    if (isCollection(node)) for (const item of node.items) this.prepare(item, anchors);
  }

  private put(words: string) {
    this.letters += words.length;
    if (this.letters > MOST_LETTERS) this.fail({ key: TOO_LARGE });
    this.out.push(words);
  }

  private tag({ tag }: { tag?: string }) {
    if (tag && !PLAIN_TAGS.has(tag)) this.notes.add("tags", tag.startsWith(CORE) ? `!!${tag.slice(CORE.length)}` : tag);
  }

  private write(node: unknown): void {
    if (++this.values > this.limit) this.fail({ key: TOO_LARGE });
    if (isAlias(node)) {
      this.notes.add("repeats", node.source);
      const target = this.targets.get(node);
      if (this.around.has(target as Node)) this.fail({ key: CIRCLE, vars: { token: node.source } }, node);
      this.write(target);
      return;
    }
    if (isScalar(node)) return this.put(this.scalar(node));
    if (!isMap(node) && !isSeq(node)) return this.put("null");
    this.tag(node);
    this.around.add(node);
    if (isMap(node)) this.members(this.entries(node));
    else {
      this.put("[");
      node.items.forEach((item, k) => {
        if (k) this.put(",");
        // In an ordered map every item is a pair.
        if (isPair(item)) this.members([this.entry(item.key, item.value)]);
        else this.write(item);
      });
      this.put("]");
    }
    this.around.delete(node);
  }

  private members(entries: Iterable<Entry>): void {
    const names = new Set<string>();
    this.put("{");
    for (const { name, value } of entries) {
      this.put(`${names.size ? "," : ""}${JSON.stringify(name)}:`);
      // 1 and "1" are both there: nothing may get lost, but a reader has to know.
      if (names.has(name)) this.notes.add("twins", name);
      names.add(name);
      this.write(value);
    }
    this.put("}");
  }

  private entry(key: unknown, value: unknown): Entry {
    const node = isAlias(key) ? this.targets.get(key) : key;
    if (isScalar(node)) {
      const { value: own } = node;
      // A name is the text that stands there: 2.50 stays 2.50.
      if (typeof own === "string") return { id: `string:${own}`, name: own, value };
      const id = typeof own === "number" || typeof own === "bigint" ? `number:${String(own)}` : `${typeof own}:${String(own)}`;
      return { id, name: node.source || "null", value };
    }
    if (!isCollection(node)) return { id: "object:null", name: "null", value };
    // YAML allows a whole list as a name. JSON has text only, so it becomes the JSON of that list.
    const { out } = this;
    this.out = [];
    this.write(node);
    const name = this.out.join("");
    this.out = out;
    this.notes.add("bigNames", "", name);
    return { id: `#${this.loose++}`, name, value };
  }

  /** The members of a map. What `<<` brings in stands in its place, and gives way to a name of its own. */
  private entries(map: YAMLMap): Iterable<Entry> {
    const found = new Map<string, Entry>();
    const own = new Set<string>();
    for (const { key, value } of map.items) {
      if (isScalar(key) && typeof key.value === "symbol") {
        const sources = this.follow(value);
        for (const one of isSeq(sources) ? sources.items : [sources]) {
          const source = this.follow(one);
          if (!isMap(source)) this.fail({ key: 'What "<<" brings in must be a map, or an alias of one.' }, key);
          if (this.around.has(source)) this.fail({ key: CIRCLE, vars: { token: source.anchor ?? "" } }, key);
          this.around.add(source);
          for (const entry of this.entries(source)) if (!found.has(entry.id)) found.set(entry.id, entry);
          this.around.delete(source);
        }
        continue;
      }
      const entry = this.entry(key, value);
      // Only an alias can bring this about, everything else the parser has noticed.
      if (own.has(entry.id)) this.fail({ key: TWICE }, key);
      own.add(entry.id);
      found.set(entry.id, entry);
    }
    return found.values();
  }

  private follow(node: unknown): unknown {
    if (!isAlias(node)) return node;
    this.notes.add("repeats", node.source);
    return this.targets.get(node);
  }

  private scalar(node: Scalar): string {
    const { value, source = "" } = node;
    if (typeof value === "string" && node.tag?.startsWith(CORE) && node.tag !== `${CORE}str`) {
      // The parser leaves `!!float 1` as text. Whatever else does not fit its tag stays text, and that is said.
      if (/:(?:int|float)$/.test(node.tag) && JSON_NUMBER.test(source)) return source;
      this.notes.add("tags", `!!${node.tag.slice(CORE.length)}`);
      return JSON.stringify(value);
    }
    this.tag(node);
    if (typeof value === "string") return JSON.stringify(value);
    if (typeof value === "boolean") return String(value);
    if (value === null || value === undefined) return "null";
    if (typeof value === "number" || typeof value === "bigint") {
      if (JSON_NUMBER.test(source)) return source;
      if (typeof value === "number" && !Number.isFinite(value)) {
        this.notes.add("noNumbers", source);
        return "null";
      }
      const now = typeof value === "bigint" ? value.toString() : withoutRounding(source, value);
      this.notes.add("numbers", source, now);
      return now;
    }
    // Dates and pictures are text in JSON, as they are in the file.
    return JSON.stringify(source);
  }
}

/** +.5 and 007.50 as 0.5 and 7.50: the same digits, in the way that JSON writes them. */
function withoutRounding(source: string, value: number): string {
  const found = /^([-+]?)(\d*)(?:\.(\d*))?([eE][-+]?\d+)?$/.exec(source.replaceAll("_", ""));
  if (!found) return String(value);
  const [, sign, whole, part, power = ""] = found;
  return `${sign === "-" ? "-" : ""}${whole.replace(/^0+(?=\d)/, "") || "0"}${part ? `.${part}` : ""}${power}`;
}

/** YAML as JSON text. Several documents in one file become a list. */
export function yamlToJson(text: string, notes = new Notes()): string {
  try {
    // merge: `<<: *anchor` (compose files, pipelines) is applied instead of becoming a name of its own.
    const documents = parseAllDocuments(text, { prettyErrors: true, merge: true, intAsBigInt: true });
    for (const document of documents) {
      const [error] = document.errors;
      if (!error) continue;
      if (error.code === "RESOURCE_EXHAUSTION") throw new ForeignError({ key: TOO_LARGE });
      const place = error.linePos?.[0];
      throw new ForeignError({ key: error.message.split("\n")[0].replace(/ at line \d+, column \d+:?$/, "") }, place?.line, place?.col, error.code);
    }
    if (!documents.length) throw new ForeignError({ key: "The YAML document is empty" });
    return new YamlReader(text, notes).read(documents);
  } catch (error) {
    if (error instanceof RangeError) throw new ForeignError({ key: TOO_LARGE });
    throw error;
  }
}

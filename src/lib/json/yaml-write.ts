import type { Notes } from "./notes";
import { ARRAY, OBJECT, TEXT, nameOf, rawOf, textOf, type DocIndex } from "./scan";
import { StringSink, toneOf, type Sink } from "./write";

/** Words that some YAML reader takes for true, false or nothing. */
const RESERVED = /^(?:y|n|yes|no|on|off|true|false|null|~|=|<<)$/i;
/** Starts like a number, a date or a time. */
const NUMBERISH = /^[-+.]?[\d.][\d_.,:eExXoOa-fA-FtTzZ+\- ]*$|^[-+]?\.(?:inf|nan)$/i;

/** Can this text stand without quotes, for YAML 1.1 and 1.2 readers alike? */
export function isPlain(text: string): boolean {
  if (text === "" || text.length > 1000) return false;
  if (/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(text) || /[\s:]$/.test(text)) return false;
  if (/: |\s#|[\u0000-\u001F\u007F-\u00A0\u2028\u2029\uD800-\uDFFF\uFEFF\uFFFE\uFFFF]/.test(text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))) return false;
  return !RESERVED.test(text) && !NUMBERISH.test(text);
}

/** In quotes everything can be said, with an escape for what a YAML reader would take for a line break or refuse. */
const inQuotes = (text: string) => JSON.stringify(text).replace(/[\u007F-\u009F\u2028\u2029\uFEFF\uFFFE\uFFFF]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Several lines read best as a block, as long as no line has anything a block cannot say. */
function isBlock(text: string): boolean {
  return text.includes("\n") && !/^[\s]|\n{2}$|[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u2028\u2029\uFEFF\uFFFE\uFFFF]|[ ]\n|[ ]$/.test(text) && !/[\uD800-\uDFFF]/.test(text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""));
}

/**
 * Write a value as YAML in block style. Numbers are copied, so they keep every digit. YAML refuses a name that is
 * there twice in one object: then the last value counts, as every JSON parser has it, and that is noted.
 */
export function writeYaml(doc: DocIndex, root: number, sink: Sink, step = 2, notes?: Notes): void {
  const scalar = (node: number, pad: string) => {
    const kind = doc.kind[node];
    if (kind === OBJECT || kind === ARRAY) return sink.add(kind === OBJECT ? "{}" : "[]", "mark", node);
    if (kind !== TEXT) return sink.add(rawOf(doc, node), toneOf(kind), node);
    const text = textOf(doc, node);
    if (isPlain(text)) return sink.add(text, "text", node);
    if (isBlock(text)) {
      const ends = text.endsWith("\n");
      sink.add(ends ? "|" : "|-", "mark", node);
      for (const line of (ends ? text.slice(0, -1) : text).split("\n")) {
        sink.newline(line ? pad : "");
        if (line) sink.add(line, "text", node);
      }
      return;
    }
    sink.add(inQuotes(text), "text", node);
  };

  const name = (node: number, key: string) => {
    const written = isPlain(key) ? key : inQuotes(key);
    // A name of more than a thousand characters needs the long form.
    if (written.length > 1000) {
      sink.add("? ", "mark", node);
      sink.add(written, "name", node);
      return true;
    }
    sink.add(written, "name", node);
    return false;
  };

  /** The entries of a container, the first one on the current line. */
  const block = (node: number, pad: string) => {
    const stop = node + doc.size[node];
    if (doc.kind[node] === ARRAY) {
      for (let child = node + 1; child < stop && !sink.full; child += doc.size[child]) {
        if (child > node + 1) sink.newline(pad);
        sink.add("- ", "mark", child);
        if (doc.kind[child] <= ARRAY && doc.count[child] > 0) block(child, `${pad}  `);
        else scalar(child, `${pad}  `);
      }
      return;
    }
    const members = new Map<string, number>();
    for (let child = node + 1; child < stop; child += doc.size[child]) {
      const key = nameOf(doc, child) as string;
      if (members.has(key)) notes?.add("doubled", key);
      members.set(key, child);
    }
    let first = true;
    for (const [key, child] of members) {
      if (sink.full) return;
      if (!first) sink.newline(pad);
      first = false;
      const holds = doc.kind[child] <= ARRAY && doc.count[child] > 0;
      const long = name(child, key);
      if (long) sink.newline(pad);
      sink.add(":", "mark", child);
      if (holds) {
        const inner = pad + " ".repeat(step);
        sink.newline(inner);
        block(child, inner);
      } else {
        sink.add(" ", "mark", child);
        scalar(child, pad + " ".repeat(step));
      }
    }
  };

  if (doc.kind[root] <= ARRAY && doc.count[root] > 0) block(root, "");
  else scalar(root, "  ");
}

export function toYaml(doc: DocIndex, step = 2, notes?: Notes): string {
  const sink = new StringSink();
  if (doc.length) writeYaml(doc, 0, sink, step, notes);
  return sink.toString() + "\n";
}


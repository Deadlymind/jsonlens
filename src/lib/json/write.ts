import { ARRAY, NULL, NUMBER, OBJECT, TEXT, nameEnd, nameOf, rawOf, type DocIndex } from "./scan";

/** What a piece of written text is, so that it can be coloured. */
export type Tone = "name" | "text" | "number" | "bool" | "null" | "mark" | "note";

/** Something that text is written into: one long string, or coloured pieces line by line. */
export interface Sink {
  /** True once nothing more is wanted. Writers stop at the next piece. */
  readonly full: boolean;
  add(text: string, tone: Tone, node: number): void;
  newline(indent: string): void;
}

/** Collects one string. Works in chunks so that a document of a hundred megabytes does not become one endless rope. */
export class StringSink implements Sink {
  readonly full = false;
  private chunks: string[] = [];
  private chunk = "";
  add(text: string) {
    this.chunk += text;
    if (this.chunk.length > 65_536) this.flush();
  }
  newline(indent: string) {
    this.chunk += "\n" + indent;
  }
  private flush() {
    this.chunks.push(this.chunk);
    this.chunk = "";
  }
  toString() {
    this.flush();
    return this.chunks.join("");
  }
}

export interface Token {
  text: string;
  tone: Tone;
  /** The value this belongs to. */
  node: number;
}

export interface Line {
  indent: number;
  tokens: Token[];
}

/** Collects the first lines as coloured pieces, for the lens, tips and small panes. */
export class LineSink implements Sink {
  readonly lines: Line[] = [{ indent: 0, tokens: [] }];
  /** Something was left out: more lines, or the rest of a long text. */
  cut = false;
  constructor(
    private maxLines = Infinity,
    private clip = Infinity,
  ) {}
  get full() {
    return this.lines.length > this.maxLines;
  }
  add(text: string, tone: Tone, node: number) {
    if (this.full) return;
    let shown = text;
    if (text.length > this.clip) {
      shown = `${text.slice(0, this.clip)}…`;
      this.cut = true;
    }
    this.lines[this.lines.length - 1].tokens.push({ text: shown, tone, node });
  }
  newline(indent: string) {
    if (this.full) return;
    this.lines.push({ indent: indent.length, tokens: [] });
  }
  finish(): Line[] {
    if (this.full) {
      this.lines.length = this.maxLines;
      this.cut = true;
    }
    return this.lines;
  }
}

/** "fit" keeps short lists and objects on one line. "min" removes all spacing. */
export type Indent = "2" | "4" | "tab" | "min" | "fit";

export interface Style {
  /** One level of indentation. Empty for no spacing at all. */
  indent: string;
  /** Put lists and objects on one line when they fit in this many characters. 0 for never. */
  width: number;
  /** Order names alphabetically. */
  sort?: boolean;
  /** Write a row of values (JSON Lines) as one list with brackets. */
  list?: boolean;
}

export const styleOf = (indent: Indent): Style =>
  indent === "min" ? { indent: "", width: 0 } : indent === "fit" ? { indent: "  ", width: 88 } : { indent: indent === "tab" ? "\t" : " ".repeat(Number(indent)), width: 0 };

export const toneOf = (kind: number): Tone => (kind === TEXT ? "text" : kind === NUMBER ? "number" : kind === NULL ? "null" : kind > NUMBER ? "bool" : "mark");

interface Frame {
  node: number;
  /** The children in the order to write them, when that is not the order of the text. */
  sorted: number[] | null;
  /** The next child: a value, or a position in `sorted`. */
  next: number;
  written: number;
  /** All on one line. */
  flat: boolean;
  /** Several short values per line. */
  fill: boolean;
}

/** Nobody wants a thousand numbers one per line: a list of short single values flows like words. */
function isFlow(doc: DocIndex, node: number): boolean {
  if (doc.kind[node] !== ARRAY || doc.size[node] !== doc.count[node] + 1) return false;
  return doc.bytes[node] / doc.count[node] <= 26;
}

/** Write a value as JSON. Single values are copied from the text, so they keep every digit. No recursion: depth is no limit. */
export function writeJson(doc: DocIndex, root: number, style: Style, sink: Sink, base = ""): void {
  const { indent, width, sort } = style;
  const tight = indent === "";
  const pads: string[] = [base];
  const pad = (depth: number) => {
    for (let k = pads.length; k <= depth; k++) pads.push(pads[k - 1] + indent);
    return pads[depth];
  };
  const frames: Frame[] = [];
  let column = base.length;
  const put = (text: string, tone: Tone, node: number) => {
    column += text.length;
    sink.add(text, tone, node);
  };
  const newline = (depth: number) => {
    const space = pad(depth);
    column = space.length;
    sink.newline(space);
  };

  /** Write a value, or open it when it holds others. */
  const open = (node: number, flat: boolean) => {
    const kind = doc.kind[node];
    if (kind > ARRAY) return put(rawOf(doc, node), toneOf(kind), node);
    if (doc.count[node] === 0) return put(kind === OBJECT ? "{}" : "[]", "mark", node);
    const own = doc.name[node] >= 0 ? nameEnd(doc, node) - doc.name[node] + 1 : 0;
    // One space after every comma and colon, and inside the braces.
    const fits = width > 0 && column + doc.bytes[node] - own + doc.size[node] + 3 <= width;
    let sorted: number[] | null = null;
    if (sort && kind === OBJECT) {
      sorted = [];
      const stop = node + doc.size[node];
      for (let child = node + 1; child < stop; child += doc.size[child]) sorted.push(child);
      const names = new Map(sorted.map((child) => [child, nameOf(doc, child) as string]));
      sorted.sort((a, b) => {
        const x = names.get(a) as string;
        const y = names.get(b) as string;
        return x < y ? -1 : x > y ? 1 : a - b;
      });
    }
    const oneLine = flat || tight || fits;
    put(kind === OBJECT ? (oneLine && !tight ? "{ " : "{") : "[", "mark", node);
    frames.push({ node, sorted, next: sorted ? 0 : node + 1, written: 0, flat: oneLine, fill: !oneLine && width > 0 && isFlow(doc, node) });
  };

  const entry = (child: number, flat: boolean) => {
    if (doc.name[child] >= 0) {
      put(doc.text.slice(doc.name[child], nameEnd(doc, child)), "name", child);
      put(tight ? ":" : ": ", "mark", child);
    }
    open(child, flat);
  };

  const rows = doc.lines && root === 0 && !style.list;
  if (rows) {
    // JSON Lines: one value per line, each without line breaks.
    for (let child = 1; child < doc.length && !sink.full; child += doc.size[child]) {
      if (child > 1) sink.newline("");
      writeJson(doc, child, { indent: "", width: 0, sort }, sink);
    }
    return;
  }

  open(root, false);
  while (frames.length && !sink.full) {
    const frame = frames[frames.length - 1];
    const { node } = frame;
    const depth = frames.length;
    if (frame.written === doc.count[node]) {
      frames.pop();
      if (!frame.flat) newline(depth - 1);
      put(doc.kind[node] === OBJECT ? (frame.flat && !tight ? " }" : "}") : "]", "mark", node);
      continue;
    }
    const child = frame.sorted ? frame.sorted[frame.next++] : frame.next;
    if (!frame.sorted) frame.next += doc.size[child];
    const first = frame.written++ === 0;
    if (frame.flat) {
      if (!first) put(tight ? "," : ", ", "mark", node);
    } else {
      if (!first) put(",", "mark", node);
      const length = doc.end[child] - doc.start[child];
      if (frame.fill && !first && column + length + 2 <= width) put(" ", "mark", node);
      else newline(depth);
    }
    entry(child, frame.flat);
  }
}

/** The whole document, or one branch of it, with other spacing. Only spacing (and, when sorted, the order of names) changes. */
export function format(doc: DocIndex, indent: Indent, options: { sort?: boolean; list?: boolean; node?: number } = {}): string {
  const sink = new StringSink();
  writeJson(doc, options.node ?? 0, { ...styleOf(indent), sort: options.sort, list: options.list }, sink);
  return sink.toString();
}

/** A list as JSON Lines: every item on a line of its own. */
export function toLines(doc: DocIndex, list = 0): string {
  if (doc.lines && list === 0) return format(doc, "min") + (doc.length > 1 ? "\n" : "");
  const sink = new StringSink();
  const stop = list + doc.size[list];
  if (doc.kind[list] !== ARRAY) {
    writeJson(doc, list, styleOf("min"), sink);
    return sink.toString() + "\n";
  }
  for (let child = list + 1; child < stop; child += doc.size[child]) {
    writeJson(doc, child, styleOf("min"), sink);
    sink.newline("");
  }
  return sink.toString();
}

export interface Excerpt {
  lines: Line[];
  cut: boolean;
}

/** The beginning of a value as coloured lines. Never writes more than is asked for, however big the value is. */
export function excerpt(doc: DocIndex, node: number, options: { lines?: number; width?: number; clip?: number; name?: boolean } = {}): Excerpt {
  const sink = new LineSink(options.lines ?? 40, options.clip ?? 400);
  if (options.name && doc.name[node] >= 0) {
    sink.add(doc.text.slice(doc.name[node], nameEnd(doc, node)), "name", node);
    sink.add(": ", "mark", node);
  }
  writeJson(doc, node, { indent: "  ", width: options.width ?? 48 }, sink);
  return { lines: sink.finish(), cut: sink.cut };
}

/** The beginning of a run of items of a long list, each on a line of its own. */
export function excerptRun(doc: DocIndex, list: number, from: number, to: number, options: { lines?: number; width?: number; clip?: number } = {}): Excerpt {
  const most = options.lines ?? 40;
  const lines: Line[] = [];
  let cut = false;
  let child = list + 1;
  for (let k = 0; k < from; k++) child += doc.size[child];
  for (let k = from; k < to && lines.length < most; k++) {
    const part = excerpt(doc, child, { ...options, lines: most - lines.length, name: true });
    cut ||= part.cut;
    lines.push(...part.lines);
    if (!part.cut && k < to - 1) part.lines[part.lines.length - 1].tokens.push({ text: ",", tone: "mark", node: list });
    child += doc.size[child];
  }
  return { lines, cut: cut || lines.length >= most };
}

/** One short line for a value, for rows, tips and blocks. */
export function preview(doc: DocIndex, node: number, room = 120): string {
  const kind = doc.kind[node];
  if (kind > ARRAY) {
    const from = doc.start[node];
    const to = doc.end[node];
    return to - from <= room ? doc.text.slice(from, to) : `${doc.text.slice(from, from + room)}…`;
  }
  let out = kind === OBJECT ? "{ " : "[";
  const stop = node + doc.size[node];
  let shown = 0;
  for (let child = node + 1; child < stop; child += doc.size[child]) {
    if (out.length >= room) break;
    if (shown++) out += ", ";
    const name = nameOf(doc, child);
    if (name !== null) out += `${name}: `;
    const inner = doc.kind[child];
    if (inner <= ARRAY) out += doc.count[child] === 0 ? (inner === OBJECT ? "{}" : "[]") : inner === OBJECT ? "{…}" : "[…]";
    else {
      const left = Math.max(8, room - out.length);
      const from = doc.start[child];
      const to = doc.end[child];
      out += to - from <= left ? doc.text.slice(from, to) : `${doc.text.slice(from, from + left)}…`;
    }
  }
  if (shown < doc.count[node]) out += ", …";
  return shown === 0 ? (kind === OBJECT ? "{}" : "[]") : out + (kind === OBJECT ? " }" : "]");
}

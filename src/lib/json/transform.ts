export type JsonType = "object" | "array" | "string" | "number" | "boolean" | "null";

export function typeOf(v: unknown): JsonType {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return "array";
  const t = typeof v;
  if (t === "object") return "object";
  if (t === "string") return "string";
  if (t === "number") return "number";
  if (t === "boolean") return "boolean";
  return "null";
}

/** Names that are whole numbers come first and in their order, as they do in JavaScript: 2 before 10. */
const place = (name: string) => (/^(?:0|[1-9]\d{0,8})$/.test(name) ? Number(name) : Infinity);

/**
 * Sorts the keys of JSON text that is already known to be valid, at every level, without parsing it into values: long
 * numbers keep every digit, 1.50 stays as written, and of two equal names both stay. Array order is preserved.
 */
export function sortText(text: string): string {
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const skip = () => {
    while (i < n && " \t\n\r".includes(text[i])) i++;
  };
  const string = () => {
    const from = i++;
    while (i < n && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    return text.slice(from, ++i);
  };
  /** Goes through the parts up to the closing bracket. */
  const each = (close: string, read: () => void) => {
    i++;
    for (skip(); i < n && text[i] !== close; skip()) {
      if (text[i] === ",") i++;
      else read();
    }
    i++;
  };
  const value = (): string => {
    skip();
    if (text[i] === '"') return string();
    if (text[i] === "[") {
      const items: string[] = [];
      each("]", () => items.push(value()));
      return `[${items.join(",")}]`;
    }
    if (text[i] === "{") {
      const members: { name: string; text: string }[] = [];
      each("}", () => {
        const key = string();
        skip();
        i++;
        members.push({ name: JSON.parse(key) as string, text: `${key}:${value()}` });
      });
      members.sort((a, b) => place(a.name) - place(b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      return `{${members.map((member) => member.text).join(",")}}`;
    }
    const from = i;
    while (i < n && !" \t\n\r,]}".includes(text[i])) i++;
    return text.slice(from, i);
  };
  return value();
}

export interface DocStats {
  /** Every value in the document: containers and primitives. */
  nodes: number;
  objects: number;
  arrays: number;
  /** Deepest level of nesting. A bare primitive is depth 0. */
  depth: number;
}

/** Count nodes without recursion so very deep or very large documents are safe. */
export function computeStats(root: unknown): DocStats {
  let nodes = 0;
  let objects = 0;
  let arrays = 0;
  let depth = 0;
  const stack: unknown[] = [root];
  const depths: number[] = [0];
  while (stack.length) {
    const v = stack.pop();
    const d = depths.pop() as number;
    nodes++;
    if (v !== null && typeof v === "object") {
      if (d + 1 > depth) depth = d + 1;
      if (Array.isArray(v)) {
        arrays++;
        for (let k = 0; k < v.length; k++) {
          const c = v[k];
          if (c !== null && typeof c === "object") {
            stack.push(c);
            depths.push(d + 1);
          } else {
            nodes++;
          }
        }
      } else {
        objects++;
        const o = v as Record<string, unknown>;
        for (const key in o) {
          const c = o[key];
          if (c !== null && typeof c === "object") {
            stack.push(c);
            depths.push(d + 1);
          } else {
            nodes++;
          }
        }
      }
    }
  }
  // Empty containers at the root still count as depth 1; a primitive root is depth 0.
  return { nodes, objects, arrays, depth };
}

export type Indent = "2" | "4" | "tab" | "min";

export function stringify(value: unknown, indent: Indent): string {
  if (indent === "min") return JSON.stringify(value);
  return JSON.stringify(value, null, indent === "tab" ? "\t" : Number(indent));
}

/**
 * Re-indents JSON text that is already known to be valid, without parsing it into values. Only whitespace
 * changes: long numbers keep every digit, 1.0 and 1e3 stay as written, and keys keep their order and duplicates.
 */
export function reformat(text: string, indent: Indent): string {
  const pad = indent === "min" ? "" : indent === "tab" ? "\t" : " ".repeat(Number(indent));
  const nl = (depth: number) => (pad ? "\n" + pad.repeat(depth) : "");
  const WS = " \t\n\r";
  const END = " \t\n\r,]}";
  const parts: string[] = [];
  const n = text.length;
  let depth = 0;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      parts.push(text.slice(i, j + 1));
      i = j + 1;
    } else if (c === "{" || c === "[") {
      let j = i + 1;
      while (j < n && WS.includes(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") {
        parts.push(c + text[j]);
        i = j + 1;
      } else {
        parts.push(c + nl(++depth));
        i++;
      }
    } else if (c === "}" || c === "]") {
      parts.push(nl(--depth) + c);
      i++;
    } else if (c === ",") {
      parts.push("," + nl(depth));
      i++;
    } else if (c === ":") {
      parts.push(pad ? ": " : ":");
      i++;
    } else if (WS.includes(c)) {
      i++;
    } else {
      let j = i;
      while (j < n && !END.includes(text[j])) j++;
      parts.push(text.slice(i, j));
      i = j;
    }
  }
  return parts.join("");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}

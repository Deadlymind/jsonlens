type Shape =
  | { kind: "primitive"; name: "string" | "number" | "boolean" | "null" }
  | { kind: "array"; items: Shape[] }
  | { kind: "object"; props: Map<string, { shapes: Shape[]; seen: number }>; total: number };

function infer(value: unknown): Shape {
  if (value === null || value === undefined) return { kind: "primitive", name: "null" };
  if (Array.isArray(value)) {
    const items: Shape[] = [];
    for (const item of value) addToUnion(items, infer(item));
    return { kind: "array", items };
  }
  if (typeof value === "object") {
    const props = new Map<string, { shapes: Shape[]; seen: number }>();
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) props.set(k, { shapes: [infer(v)], seen: 1 });
    return { kind: "object", props, total: 1 };
  }
  if (typeof value === "string") return { kind: "primitive", name: "string" };
  if (typeof value === "number") return { kind: "primitive", name: "number" };
  return { kind: "primitive", name: "boolean" };
}

/** Add a shape to a union, merging it with a member of the same kind when there is one. */
function addToUnion(union: Shape[], shape: Shape) {
  for (const member of union) {
    if (member.kind === "primitive" && shape.kind === "primitive" && member.name === shape.name) return;
    if (member.kind === "array" && shape.kind === "array") {
      for (const s of shape.items) addToUnion(member.items, s);
      return;
    }
    if (member.kind === "object" && shape.kind === "object") {
      member.total += shape.total;
      for (const [k, p] of shape.props) {
        const existing = member.props.get(k);
        if (existing) {
          existing.seen += p.seen;
          for (const s of p.shapes) addToUnion(existing.shapes, s);
        } else {
          member.props.set(k, p);
        }
      }
      return;
    }
  }
  union.push(shape);
}

function pascal(name: string): string {
  const parts = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
  let out = parts.map((p) => p[0].toUpperCase() + p.slice(1)).join("");
  if (!out) out = "Item";
  if (/^[0-9]/.test(out)) out = `T${out}`;
  return out;
}

function singular(name: string): string {
  if (/ies$/i.test(name) && name.length > 4) return name.slice(0, -3) + "y";
  if (/(ses|xes|zes|ches|shes)$/i.test(name)) return name.slice(0, -2);
  if (/s$/i.test(name) && !/ss$/i.test(name) && name.length > 2) return name.slice(0, -1);
  return name;
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Generate TypeScript interfaces that describe a JSON value. */
export function jsonToTypeScript(value: unknown, rootName = "Root"): string {
  const declared = new Map<string, string>(); // interface name -> body
  const bodyToName = new Map<string, string>();
  const order: string[] = [];

  const uniqueName = (hint: string, body: string, at: number): string => {
    const same = bodyToName.get(body);
    if (same && same.replace(/\d+$/, "") === hint) return same;
    let name = hint;
    let n = 2;
    while (declared.has(name)) {
      if (declared.get(name) === body) return name;
      name = `${hint}${n++}`;
    }
    declared.set(name, body);
    bodyToName.set(body, name);
    // Insert before the nested interfaces found while rendering the body, so parents come first.
    order.splice(at, 0, name);
    return name;
  };

  const renderUnion = (shapes: Shape[], hint: string): string => {
    if (shapes.length === 0) return "unknown";
    const parts = shapes.map((s) => render(s, hint));
    // Keep null last so unions read naturally: `string | null`.
    parts.sort((a, b) => Number(a === "null") - Number(b === "null"));
    return [...new Set(parts)].join(" | ");
  };

  const render = (shape: Shape, hint: string): string => {
    if (shape.kind === "primitive") return shape.name;
    if (shape.kind === "array") {
      const inner = renderUnion(shape.items, singular(hint));
      return inner.includes(" | ") ? `(${inner})[]` : `${inner}[]`;
    }
    if (shape.props.size === 0) return "Record<string, unknown>";
    const at = order.length;
    const lines: string[] = [];
    for (const [key, prop] of shape.props) {
      const optional = prop.seen < shape.total ? "?" : "";
      const name = IDENT.test(key) ? key : JSON.stringify(key);
      lines.push(`  ${name}${optional}: ${renderUnion(prop.shapes, pascal(key))};`);
    }
    return uniqueName(pascal(hint), lines.join("\n"), at);
  };

  const root = infer(value);
  const rootType = render(root, root.kind === "array" ? `${rootName}Items` : rootName);
  const blocks = order.map((name) => `export interface ${name} {\n${declared.get(name)}\n}`);
  if (root.kind !== "object" || root.props.size === 0) {
    blocks.unshift(`export type ${pascal(rootName)} = ${rootType};`);
  }
  return blocks.join("\n\n") + "\n";
}

import type { PathSegment } from "./paths";

export interface PathMatch {
  path: PathSegment[];
  value: unknown;
}

export class JsonPathError extends Error {
  constructor(
    message: string,
    public position: number,
  ) {
    super(message);
  }
}

type Selector =
  | { kind: "name"; name: string }
  | { kind: "index"; index: number }
  | { kind: "wildcard" }
  | { kind: "slice"; start?: number; end?: number; step?: number }
  | { kind: "filter"; expr: Expr };

interface Step {
  recursive: boolean;
  selectors: Selector[];
}

type Expr =
  | { t: "lit"; v: unknown }
  | { t: "path"; root: "@" | "$"; steps: Step[] }
  | { t: "not"; e: Expr }
  | { t: "and" | "or"; a: Expr; b: Expr }
  | { t: "cmp"; op: string; a: Expr; b: Expr }
  | { t: "regex"; a: Expr; re: RegExp }
  | { t: "fn"; name: string; args: Expr[] };

const MAX_MATCHES = 200_000;

class Parser {
  i = 0;
  constructor(private s: string) {}

  fail(msg: string, at = this.i): never {
    throw new JsonPathError(msg, at);
  }
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }
  peek() {
    return this.s[this.i];
  }
  eat(str: string) {
    if (this.s.startsWith(str, this.i)) {
      this.i += str.length;
      return true;
    }
    return false;
  }

  parseQuery(): Step[] {
    this.ws();
    let steps: Step[] = [];
    // Be forgiving: allow "store.book[0]" or ".store" without the leading $.
    if (!this.eat("$") && this.peek() !== "." && this.peek() !== "[") {
      steps = [{ recursive: false, selectors: [this.memberName()] }];
    }
    steps = steps.concat(this.steps());
    this.ws();
    if (this.i < this.s.length) this.fail(`Unexpected "${this.peek()}"`);
    return steps;
  }

  memberName(): Selector {
    if (this.eat("*")) return { kind: "wildcard" };
    const m = /^[^\s.\[\]()=!<>&|,'"*?@:]+/.exec(this.s.slice(this.i));
    if (!m) this.fail("Expected a property name");
    this.i += m[0].length;
    return { kind: "name", name: m[0] };
  }

  steps(): Step[] {
    const out: Step[] = [];
    for (;;) {
      if (this.eat("..")) {
        if (this.peek() === "[") out.push({ recursive: true, selectors: this.bracket() });
        else out.push({ recursive: true, selectors: [this.memberName()] });
      } else if (this.peek() === ".") {
        this.i++;
        out.push({ recursive: false, selectors: [this.memberName()] });
      } else if (this.peek() === "[") {
        out.push({ recursive: false, selectors: this.bracket() });
      } else {
        return out;
      }
    }
  }

  bracket(): Selector[] {
    this.i++; // [
    const sels: Selector[] = [];
    for (;;) {
      this.ws();
      const c = this.peek();
      if (c === undefined) this.fail('Missing closing "]"');
      if (c === "'" || c === '"') {
        sels.push({ kind: "name", name: this.quoted() });
      } else if (c === "*") {
        this.i++;
        sels.push({ kind: "wildcard" });
      } else if (c === "?") {
        this.i++;
        this.ws();
        sels.push({ kind: "filter", expr: this.or() });
      } else {
        sels.push(this.indexOrSlice());
      }
      this.ws();
      if (this.eat(",")) continue;
      if (this.eat("]")) return sels;
      this.fail('Expected "," or "]"');
    }
  }

  quoted(): string {
    const q = this.s[this.i++];
    let out = "";
    while (this.i < this.s.length) {
      const c = this.s[this.i++];
      if (c === q) return out;
      if (c === "\\") {
        const e = this.s[this.i++];
        if (e === "n") out += "\n";
        else if (e === "t") out += "\t";
        else if (e === "u") {
          out += String.fromCharCode(parseInt(this.s.slice(this.i, this.i + 4), 16));
          this.i += 4;
        } else out += e ?? "";
      } else out += c;
    }
    this.fail("Unterminated string");
  }

  int(): number | undefined {
    const m = /^-?\d+/.exec(this.s.slice(this.i));
    if (!m) return undefined;
    this.i += m[0].length;
    return Number(m[0]);
  }

  indexOrSlice(): Selector {
    const at = this.i;
    const start = this.int();
    this.ws();
    if (this.peek() !== ":") {
      if (start === undefined) this.fail("Expected an index, a quoted name, *, a slice or a ?filter", at);
      return { kind: "index", index: start };
    }
    this.i++;
    this.ws();
    const end = this.int();
    this.ws();
    let step: number | undefined;
    if (this.eat(":")) {
      this.ws();
      step = this.int();
    }
    if (step === 0) this.fail("A slice step cannot be 0", at);
    return { kind: "slice", start, end, step };
  }

  // ---- filter expressions ----
  or(): Expr {
    let a = this.and();
    for (;;) {
      this.ws();
      if (this.eat("||")) a = { t: "or", a, b: this.and() };
      else return a;
    }
  }
  and(): Expr {
    let a = this.unary();
    for (;;) {
      this.ws();
      if (this.eat("&&")) a = { t: "and", a, b: this.unary() };
      else return a;
    }
  }
  unary(): Expr {
    this.ws();
    if (this.peek() === "!" && this.s[this.i + 1] !== "=") {
      this.i++;
      return { t: "not", e: this.unary() };
    }
    return this.comparison();
  }
  comparison(): Expr {
    const a = this.operand();
    this.ws();
    if (this.eat("=~")) {
      this.ws();
      return { t: "regex", a, re: this.regex() };
    }
    for (const op of ["===", "!==", "==", "!=", "<=", ">=", "<", ">"]) {
      if (this.eat(op)) {
        const b = this.operand();
        return { t: "cmp", op: op.length === 3 ? op.slice(0, 2) : op, a, b };
      }
    }
    return a;
  }
  regex(): RegExp {
    const at = this.i;
    if (this.peek() === "/") {
      this.i++;
      let src = "";
      while (this.i < this.s.length && this.s[this.i] !== "/") {
        if (this.s[this.i] === "\\") src += this.s[this.i++];
        src += this.s[this.i++];
      }
      if (this.peek() !== "/") this.fail("Unterminated regular expression", at);
      this.i++;
      const flags = /^[a-z]*/.exec(this.s.slice(this.i))?.[0] ?? "";
      this.i += flags.length;
      try {
        return new RegExp(src, flags.replace(/[^imsu]/g, ""));
      } catch {
        this.fail("Invalid regular expression", at);
      }
    }
    if (this.peek() === "'" || this.peek() === '"') {
      const src = this.quoted();
      try {
        return new RegExp(src);
      } catch {
        this.fail("Invalid regular expression", at);
      }
    }
    this.fail("Expected a /regular expression/ after =~");
  }
  operand(): Expr {
    this.ws();
    const c = this.peek();
    if (c === "(") {
      this.i++;
      const e = this.or();
      this.ws();
      if (!this.eat(")")) this.fail('Missing closing ")"');
      return e;
    }
    if (c === "@" || c === "$") {
      this.i++;
      return { t: "path", root: c, steps: this.steps() };
    }
    if (c === "'" || c === '"') return { t: "lit", v: this.quoted() };
    const num = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(this.s.slice(this.i));
    if (num) {
      this.i += num[0].length;
      return { t: "lit", v: Number(num[0]) };
    }
    const word = /^[A-Za-z_]+/.exec(this.s.slice(this.i));
    if (word) {
      this.i += word[0].length;
      if (word[0] === "true") return { t: "lit", v: true };
      if (word[0] === "false") return { t: "lit", v: false };
      if (word[0] === "null") return { t: "lit", v: null };
      this.ws();
      if (this.eat("(")) {
        const args: Expr[] = [];
        this.ws();
        if (!this.eat(")")) {
          for (;;) {
            args.push(this.or());
            this.ws();
            if (this.eat(")")) break;
            if (!this.eat(",")) this.fail('Expected "," or ")"');
          }
        }
        if (!["length", "count", "match", "search", "value"].includes(word[0])) {
          this.fail(`Unknown function ${word[0]}()`);
        }
        return { t: "fn", name: word[0], args };
      }
      this.fail(`Unexpected "${word[0]}". Strings need quotes inside a filter`);
    }
    this.fail("Expected a value, @ or $ in the filter");
  }
}

const isContainer = (v: unknown): v is object => v !== null && typeof v === "object";

function eachChild(v: unknown, fn: (key: PathSegment, child: unknown) => void) {
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) fn(i, v[i]);
  } else if (isContainer(v)) {
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) fn(k, o[k]);
  }
}

class Evaluator {
  truncated = false;
  constructor(private root: unknown) {}

  run(steps: Step[], start: PathMatch[], limit = MAX_MATCHES): PathMatch[] {
    let current = start;
    for (const step of steps) {
      const next: PathMatch[] = [];
      for (const node of current) {
        if (step.recursive) this.descend(node, step.selectors, next, limit);
        else this.select(node, step.selectors, next, limit);
        if (next.length >= limit) break;
      }
      if (next.length >= limit) {
        this.truncated = true;
        next.length = limit;
      }
      current = next;
    }
    return current;
  }

  descend(node: PathMatch, sels: Selector[], out: PathMatch[], limit: number) {
    const stack: PathMatch[] = [node];
    while (stack.length && out.length < limit) {
      const cur = stack.pop() as PathMatch;
      this.select(cur, sels, out, limit, true);
      if (!isContainer(cur.value)) continue;
      const kids: PathMatch[] = [];
      eachChild(cur.value, (k, child) => {
        if (isContainer(child)) kids.push({ path: [...cur.path, k], value: child });
      });
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
  }

  select(node: PathMatch, sels: Selector[], out: PathMatch[], limit: number, recursive = false) {
    const v = node.value;
    if (!isContainer(v)) return;
    for (const sel of sels) {
      if (out.length >= limit) return;
      switch (sel.kind) {
        case "name":
          if (!Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, sel.name)) {
            out.push({ path: [...node.path, sel.name], value: (v as Record<string, unknown>)[sel.name] });
          } else if (!recursive && Array.isArray(v) && sel.name === "length") {
            out.push({ path: [...node.path, "length"], value: v.length });
          }
          break;
        case "index":
          if (Array.isArray(v)) {
            const idx = sel.index < 0 ? v.length + sel.index : sel.index;
            if (idx >= 0 && idx < v.length) out.push({ path: [...node.path, idx], value: v[idx] });
          }
          break;
        case "wildcard":
          eachChild(v, (k, child) => {
            if (out.length < limit) out.push({ path: [...node.path, k], value: child });
          });
          break;
        case "slice":
          if (Array.isArray(v)) {
            const len = v.length;
            const step = sel.step ?? 1;
            const norm = (x: number) => (x < 0 ? len + x : x);
            if (step > 0) {
              const s = Math.min(Math.max(norm(sel.start ?? 0), 0), len);
              const e = Math.min(Math.max(norm(sel.end ?? len), 0), len);
              for (let i = s; i < e && out.length < limit; i += step) out.push({ path: [...node.path, i], value: v[i] });
            } else {
              const s = Math.min(Math.max(norm(sel.start ?? len - 1), -1), len - 1);
              const e = Math.min(Math.max(sel.end === undefined ? -1 : norm(sel.end), -1), len - 1);
              for (let i = s; i > e && out.length < limit; i += step) out.push({ path: [...node.path, i], value: v[i] });
            }
          }
          break;
        case "filter":
          eachChild(v, (k, child) => {
            if (out.length < limit && this.truthy(this.evalExpr(sel.expr, child), sel.expr)) {
              out.push({ path: [...node.path, k], value: child });
            }
          });
          break;
      }
    }
  }

  /** A bare path in a filter is an existence test; everything else is a boolean. */
  truthy(result: unknown, expr: Expr): boolean {
    if (expr.t === "path") return result !== NOTHING;
    return result === true;
  }

  /** Every value one side of a comparison stands for: all nodes of a sub-query such as @.tags[*], otherwise its single value. */
  operands(e: Expr, current: unknown): unknown[] {
    if (e.t === "path") {
      const was = this.truncated;
      const found = this.run(e.steps, [{ path: [], value: e.root === "@" ? current : this.root }]);
      this.truncated = was;
      if (found.length > 1) return found.map((m) => m.value);
    }
    return [this.evalExpr(e, current)];
  }

  evalExpr(e: Expr, current: unknown): unknown {
    switch (e.t) {
      case "lit":
        return e.v;
      case "path": {
        const base = e.root === "@" ? current : this.root;
        // A sub-query inside a filter must see every node (a limit of 2 hid matches from the third on),
        // and its own size must not mark the whole result as cut short.
        const was = this.truncated;
        const found = this.run(e.steps, [{ path: [], value: base }]);
        this.truncated = was;
        if (found.length === 0) {
          // `@.length` on strings, for convenience.
          const last = e.steps[e.steps.length - 1]?.selectors[0];
          if (e.steps.length === 1 && last?.kind === "name" && last.name === "length" && typeof base === "string") return base.length;
          return NOTHING;
        }
        return found[0].value;
      }
      case "not":
        return !this.truthy(this.evalExpr(e.e, current), e.e);
      case "and":
        return this.truthy(this.evalExpr(e.a, current), e.a) && this.truthy(this.evalExpr(e.b, current), e.b);
      case "or":
        return this.truthy(this.evalExpr(e.a, current), e.a) || this.truthy(this.evalExpr(e.b, current), e.b);
      case "regex": {
        const { re } = e;
        return this.operands(e.a, current).some((a) => typeof a === "string" && re.test(a));
      }
      case "cmp": {
        const { op } = e;
        const right = this.operands(e.b, current);
        return this.operands(e.a, current).some((a) => right.some((b) => compare(op, a, b)));
      }
      case "fn": {
        const args = e.args.map((a) => this.evalExpr(a, current));
        const a0 = args[0];
        switch (e.name) {
          case "length":
            if (typeof a0 === "string" || Array.isArray(a0)) return a0.length;
            if (isContainer(a0)) return Object.keys(a0).length;
            return NOTHING;
          case "count": {
            const arg = e.args[0];
            if (arg?.t !== "path") return NOTHING;
            return this.run(arg.steps, [{ path: [], value: arg.root === "@" ? current : this.root }], 100_000).length;
          }
          case "value":
            return a0;
          case "match":
          case "search": {
            if (typeof a0 !== "string" || typeof args[1] !== "string") return false;
            try {
              const re = new RegExp(e.name === "match" ? `^(?:${args[1]})$` : args[1], "u");
              return re.test(a0);
            } catch {
              return false;
            }
          }
        }
        return NOTHING;
      }
    }
  }
}

const NOTHING = Symbol("nothing");

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isContainer(a) || !isContainer(b)) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function compare(op: string, a: unknown, b: unknown): boolean {
  if (op === "==") return a === NOTHING || b === NOTHING ? a === b : deepEqual(a, b);
  if (op === "!=") return a === NOTHING || b === NOTHING ? a !== b : !deepEqual(a, b);
  if (a === NOTHING || b === NOTHING) return false;
  const comparable = (typeof a === "number" && typeof b === "number") || (typeof a === "string" && typeof b === "string");
  if (!comparable) return false;
  const x = a as number;
  const y = b as number;
  switch (op) {
    case "<": return x < y;
    case "<=": return x <= y;
    case ">": return x > y;
    case ">=": return x >= y;
  }
  return false;
}

export interface QueryResult {
  matches: PathMatch[];
  /** True when the result was cut off at the match limit. */
  truncated: boolean;
}

/** Evaluate a JSONPath expression (RFC 9535 syntax plus the common `=~` regex operator). */
export function queryJsonPath(root: unknown, expression: string): QueryResult {
  const steps = new Parser(expression).parseQuery();
  const ev = new Evaluator(root);
  const matches = ev.run(steps, [{ path: [], value: root }]);
  return { matches, truncated: ev.truncated };
}

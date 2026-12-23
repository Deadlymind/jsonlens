import { SaidError, type Said } from "./said";
import { ARRAY, FALSE, NULL, NUMBER, TEXT, TRUE, childAt, isContainer, nameOf, textOf, type DocIndex } from "./scan";

/** Functions of RFC 9535 and how many arguments they take. */
const FUNCTIONS = new Map([
  ["length", 1],
  ["count", 1],
  ["value", 1],
  ["match", 2],
  ["search", 2],
]);
const ESCAPES = new Map([
  ["n", "\n"],
  ["t", "\t"],
  ["r", "\r"],
  ["b", "\b"],
  ["f", "\f"],
]);

export class QueryError extends SaidError {
  constructor(
    key: string,
    /** Zero-based position in the expression. */
    readonly position: number,
    vars?: Said["vars"],
  ) {
    super(key, vars);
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

/** A number as somebody wrote it. It is compared digit by digit, so nothing is rounded. */
class Numeral {
  constructor(readonly written: string) {}
}
type Literal = string | Numeral | boolean | null;

type Expr =
  | { t: "lit"; v: Literal }
  | { t: "path"; root: "@" | "$"; steps: Step[] }
  | { t: "not"; e: Expr }
  | { t: "and" | "or"; a: Expr; b: Expr }
  | { t: "cmp"; op: string; a: Expr; b: Expr }
  | { t: "regex"; a: Expr; re: RegExp }
  | { t: "fn"; name: string; args: Expr[] };

export const MAX_MATCHES = 200_000;

class Parser {
  i = 0;
  constructor(private s: string) {}

  fail(key: string, at = this.i, token?: string): never {
    throw new QueryError(key, at, token === undefined ? undefined : { token });
  }
  /** The sign at this place, all of it. */
  sign(): string {
    return String.fromCodePoint(this.s.codePointAt(this.i) ?? 0);
  }
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }
  peek(): string | undefined {
    return this.s[this.i];
  }
  eat(part: string) {
    if (!this.s.startsWith(part, this.i)) return false;
    this.i += part.length;
    return true;
  }

  query(): Step[] {
    this.ws();
    let steps: Step[] = [];
    // Forgiving: "store.book[0]" and ".store" work without the leading $.
    if (!this.eat("$") && this.peek() !== "." && this.peek() !== "[") {
      if (this.peek() === "@") this.fail("Start with $, the whole document. @ is the current value inside a filter.");
      steps = [{ recursive: false, selectors: [this.member()] }];
    }
    steps = steps.concat(this.steps());
    this.ws();
    if (this.i < this.s.length) this.fail('Unexpected "{token}"', this.i, this.sign());
    return steps;
  }

  member(): Selector {
    if (this.eat("*")) return { kind: "wildcard" };
    const found = /^[^\s.[\]()=!<>&|,'"*?@:]+/.exec(this.s.slice(this.i));
    if (!found) this.fail("Expected a property name");
    this.i += found[0].length;
    return { kind: "name", name: found[0] };
  }

  steps(): Step[] {
    const out: Step[] = [];
    for (;;) {
      if (this.eat("..")) {
        out.push({ recursive: true, selectors: this.peek() === "[" ? this.bracket() : [this.member()] });
      } else if (this.peek() === ".") {
        this.i++;
        out.push({ recursive: false, selectors: [this.member()] });
      } else if (this.peek() === "[") {
        out.push({ recursive: false, selectors: this.bracket() });
      } else return out;
    }
  }

  bracket(): Selector[] {
    this.i++;
    const selectors: Selector[] = [];
    for (;;) {
      this.ws();
      const c = this.peek();
      if (c === undefined) this.fail('Missing closing "]"');
      if (c === "'" || c === '"') selectors.push({ kind: "name", name: this.quoted() });
      else if (c === "*") {
        this.i++;
        selectors.push({ kind: "wildcard" });
      } else if (c === "?") {
        this.i++;
        this.ws();
        selectors.push({ kind: "filter", expr: this.or() });
      } else selectors.push(this.indexOrSlice());
      this.ws();
      if (this.eat(",")) continue;
      if (this.eat("]")) return selectors;
      this.fail(this.peek() === undefined ? 'Missing closing "]"' : 'Expected "," or "]"');
    }
  }

  quoted(): string {
    const at = this.i;
    const quote = this.s[this.i++];
    let out = "";
    while (this.i < this.s.length) {
      const c = this.s[this.i++];
      if (c === quote) return out;
      if (c !== "\\") {
        out += c;
        continue;
      }
      const e = this.s[this.i++];
      if (e === "u") {
        const hex = this.s.slice(this.i, this.i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.fail("Invalid \\u escape: it needs four hexadecimal digits", this.i - 2);
        out += String.fromCharCode(parseInt(hex, 16));
        this.i += 4;
      } else out += ESCAPES.get(e) ?? e ?? "";
    }
    this.fail("Unterminated string", at);
  }

  int(): number | undefined {
    const found = /^-?\d+/.exec(this.s.slice(this.i));
    if (!found) return undefined;
    this.i += found[0].length;
    return Number(found[0]);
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

  or(): Expr {
    let a = this.and();
    for (;;) {
      this.ws();
      if (!this.eat("||")) return a;
      a = { t: "or", a, b: this.and() };
    }
  }
  and(): Expr {
    let a = this.unary();
    for (;;) {
      this.ws();
      if (!this.eat("&&")) return a;
      a = { t: "and", a, b: this.unary() };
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
      if (this.eat(op)) return { t: "cmp", op: op.length === 3 ? op.slice(0, 2) : op, a, b: this.operand() };
    }
    if (this.peek() === "=") this.fail('Use "==" to compare');
    return a;
  }
  regex(): RegExp {
    const at = this.i;
    const make = (source: string, flags = "") => {
      try {
        return new RegExp(source, flags);
      } catch {
        this.fail("Invalid regular expression", at);
      }
    };
    if (this.peek() === "/") {
      this.i++;
      let source = "";
      while (this.i < this.s.length && this.s[this.i] !== "/") {
        if (this.s[this.i] === "\\") source += this.s[this.i++];
        source += this.s[this.i++] ?? "";
      }
      if (this.peek() !== "/") this.fail("Unterminated regular expression", at);
      this.i++;
      const flags = /^[a-z]*/.exec(this.s.slice(this.i))?.[0] ?? "";
      this.i += flags.length;
      return make(source, [...new Set(flags.replace(/[^imsu]/g, ""))].join(""));
    }
    if (this.peek() === "'" || this.peek() === '"') return make(this.quoted());
    this.fail("Expected a /regular expression/ after =~");
  }
  operand(): Expr {
    this.ws();
    const c = this.peek();
    if (c === "(") {
      this.i++;
      const inner = this.or();
      this.ws();
      if (!this.eat(")")) this.fail('Missing closing ")"');
      return inner;
    }
    if (c === "@" || c === "$") {
      this.i++;
      return { t: "path", root: c, steps: this.steps() };
    }
    if (c === "'" || c === '"') return { t: "lit", v: this.quoted() };
    const number = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(this.s.slice(this.i));
    if (number) {
      this.i += number[0].length;
      // .5 and 5. are fine here, and mean 0.5 and 5.
      const written = number[0].replace(/^(-?)\./, "$10.").replace(/\.(?!\d)/, "").replace(/^(-?)0+(?=\d)/, "$1");
      return { t: "lit", v: new Numeral(written) };
    }
    const word = /^[A-Za-z_]+/.exec(this.s.slice(this.i));
    if (!word) this.fail("Expected a value, @ or $ in the filter");
    const at = this.i;
    this.i += word[0].length;
    if (word[0] === "true") return { t: "lit", v: true };
    if (word[0] === "false") return { t: "lit", v: false };
    if (word[0] === "null") return { t: "lit", v: null };
    this.ws();
    if (!this.eat("(")) this.fail('Unexpected "{token}". Strings need quotes inside a filter', at, word[0]);
    const args: Expr[] = [];
    this.ws();
    while (!this.eat(")")) {
      args.push(this.or());
      this.ws();
      if (this.eat(")")) break;
      if (!this.eat(",")) this.fail(this.peek() === undefined ? 'Missing closing ")"' : 'Expected "," or ")"');
    }
    const wanted = FUNCTIONS.get(word[0]);
    if (wanted === undefined) this.fail("Unknown function {token}()", at, word[0]);
    if (args.length !== wanted) this.fail(wanted === 1 ? "This function takes one argument" : "This function takes two arguments", at);
    return { t: "fn", name: word[0], args };
  }
}

/** What an expression stands for: a value of the document, a computed one, or nothing. */
const NOTHING = Symbol("nothing");
type Value = { node: number } | Literal | typeof NOTHING;

const isNode = (value: Value): value is { node: number } => typeof value === "object" && value !== null && !(value instanceof Numeral);
const counted = (count: number) => new Numeral(String(count));

/** Compare two written numbers without rounding them: 1.0 equals 1e0, but not 1.00000000000000000001. */
export function compareNumbers(a: string, b: string): number {
  if (a === b) return 0;
  const x = Number(a);
  const y = Number(b);
  if (x !== y) return x < y ? -1 : 1;
  const left = decimal(a);
  const right = decimal(b);
  if (left.digits === right.digits && left.exponent === right.exponent) return 0;
  if (left.negative !== right.negative) return left.digits === "" && right.digits === "" ? 0 : left.negative ? -1 : 1;
  const sign = left.negative ? -1 : 1;
  const high = left.digits.length + left.exponent - (right.digits.length + right.exponent);
  if (high !== 0) return high > 0 ? sign : -sign;
  return left.digits < right.digits ? -sign : sign;
}

/** A written number as its digits without outer zeros, times a power of ten. */
export function decimal(written: string): { negative: boolean; digits: string; exponent: number } {
  const [, minus, whole, fraction = "", power = "0"] = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([-+]?\d+))?$/.exec(written) ?? ["", "", "0"];
  let digits = whole + fraction;
  let exponent = Number(power) - fraction.length;
  const trimmed = digits.replace(/0+$/, "");
  exponent += digits.length - trimmed.length;
  digits = trimmed.replace(/^0+/, "");
  if (digits === "") return { negative: false, digits, exponent: 0 };
  return { negative: minus === "-", digits, exponent };
}

/** Structural equality of two values, also across two documents. The order of names does not matter. */
export function equalNodes(a: DocIndex, x: number, b: DocIndex, y: number): boolean {
  const kind = a.kind[x];
  if (kind !== b.kind[y]) return false;
  if (kind === TEXT) return a.escaped[x] & 1 || b.escaped[y] & 1 ? textOf(a, x) === textOf(b, y) : a.text.slice(a.start[x], a.end[x]) === b.text.slice(b.start[y], b.end[y]);
  if (kind === NUMBER) return compareNumbers(a.text.slice(a.start[x], a.end[x]), b.text.slice(b.start[y], b.end[y])) === 0;
  if (kind > ARRAY) return true;
  if (a.count[x] !== b.count[y]) return false;
  const stop = x + a.size[x];
  if (kind === ARRAY) {
    for (let i = x + 1, j = y + 1; i < stop; i += a.size[i], j += b.size[j]) if (!equalNodes(a, i, b, j)) return false;
    return true;
  }
  let guess = y + 1;
  for (let i = x + 1; i < stop; i += a.size[i]) {
    // Most of the time the names are in the same order: look at the same place first.
    const name = nameOf(a, i) as string;
    const j = guess < y + b.size[y] && nameOf(b, guess) === name ? guess : childAt(b, y, name);
    if (j < 0 || !equalNodes(a, i, b, j)) return false;
    guess = j + b.size[j];
  }
  return true;
}

class Evaluator {
  truncated = false;
  constructor(private doc: DocIndex) {}

  run(steps: Step[], from: number[], limit = MAX_MATCHES): number[] {
    let current = from;
    for (const step of steps) {
      const next: number[] = [];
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

  /** The value itself and every container below it, in reading order: simply the next values of the index. */
  descend(branch: number, selectors: Selector[], out: number[], limit: number) {
    const stop = branch + this.doc.size[branch];
    for (let node = branch; node < stop && out.length < limit; node++) if (isContainer(this.doc, node)) this.select(node, selectors, out, limit);
  }

  select(node: number, selectors: Selector[], out: number[], limit: number) {
    const { doc } = this;
    if (!isContainer(doc, node)) return;
    const stop = node + doc.size[node];
    const list = doc.kind[node] === ARRAY;
    for (const selector of selectors) {
      if (out.length >= limit) return;
      switch (selector.kind) {
        case "name": {
          if (list) break;
          const found = childAt(doc, node, selector.name);
          if (found >= 0) out.push(found);
          break;
        }
        case "index": {
          if (!list) break;
          const found = childAt(doc, node, selector.index < 0 ? doc.count[node] + selector.index : selector.index);
          if (found >= 0) out.push(found);
          break;
        }
        case "wildcard":
          for (let child = node + 1; child < stop && out.length < limit; child += doc.size[child]) out.push(child);
          break;
        case "slice": {
          if (!list) break;
          const length = doc.count[node];
          const step = selector.step ?? 1;
          const place = (at: number) => (at < 0 ? length + at : at);
          const clamp = (at: number, low: number, high: number) => Math.min(Math.max(at, low), high);
          const children: number[] = [];
          for (let child = node + 1; child < stop; child += doc.size[child]) children.push(child);
          if (step > 0) {
            const end = clamp(place(selector.end ?? length), 0, length);
            for (let at = clamp(place(selector.start ?? 0), 0, length); at < end && out.length < limit; at += step) out.push(children[at]);
          } else {
            const end = selector.end === undefined ? -1 : clamp(place(selector.end), -1, length - 1);
            for (let at = clamp(place(selector.start ?? length - 1), -1, length - 1); at > end && out.length < limit; at += step) out.push(children[at]);
          }
          break;
        }
        case "filter":
          for (let child = node + 1; child < stop && out.length < limit; child += doc.size[child]) if (this.holds(selector.expr, child)) out.push(child);
          break;
      }
    }
  }

  /** A bare path in a filter asks whether something is there; everything else is true or false. */
  holds(expr: Expr, current: number): boolean {
    const result = this.evaluate(expr, current);
    return expr.t === "path" ? result !== NOTHING : result === true;
  }

  /** The values of a query inside a filter. They must not mark the whole result as cut short. */
  inner(expr: Expr & { t: "path" }, current: number): number[] {
    const was = this.truncated;
    const found = this.run(expr.steps, [expr.root === "@" ? current : 0]);
    this.truncated = was;
    return found;
  }

  /** Every value one side of a comparison stands for: all of them for a query such as @.tags[*]. */
  sides(expr: Expr, current: number): Value[] {
    if (expr.t === "path") {
      const found = this.inner(expr, current);
      if (found.length > 1) return found.map((node) => ({ node }));
    }
    return [this.evaluate(expr, current)];
  }

  text(value: Value): string | null {
    if (typeof value === "string") return value;
    return isNode(value) && this.doc.kind[value.node] === TEXT ? textOf(this.doc, value.node) : null;
  }

  evaluate(expr: Expr, current: number): Value {
    switch (expr.t) {
      case "lit":
        return expr.v;
      case "path": {
        const found = this.inner(expr, current);
        if (found.length) return { node: found[0] };
        // A convenience many tools have: `@.tags.length` and `@.name.length`.
        const last = expr.steps[expr.steps.length - 1]?.selectors[0];
        if (last?.kind === "name" && last.name === "length") {
          const base = this.inner({ ...expr, steps: expr.steps.slice(0, -1) }, current);
          if (base.length === 1) return this.lengthOf({ node: base[0] });
        }
        return NOTHING;
      }
      case "not":
        return !this.holds(expr.e, current);
      case "and":
        return this.holds(expr.a, current) && this.holds(expr.b, current);
      case "or":
        return this.holds(expr.a, current) || this.holds(expr.b, current);
      case "regex":
        return this.sides(expr.a, current).some((side) => {
          const text = this.text(side);
          return text !== null && expr.re.test(text);
        });
      case "cmp": {
        const right = this.sides(expr.b, current);
        return this.sides(expr.a, current).some((a) => right.some((b) => this.compare(expr.op, a, b)));
      }
      case "fn": {
        if (expr.name === "count") {
          const [query] = expr.args;
          return query.t === "path" ? counted(this.inner(query, current).length) : NOTHING;
        }
        const first = this.evaluate(expr.args[0], current);
        if (expr.name === "value") return first;
        if (expr.name === "length") return this.lengthOf(first);
        const text = this.text(first);
        const source = this.text(this.evaluate(expr.args[1], current));
        if (text === null || source === null) return false;
        try {
          return new RegExp(expr.name === "match" ? `^(?:${source})$` : source, "u").test(text);
        } catch {
          return false;
        }
      }
    }
  }

  lengthOf(value: Value): Value {
    const text = this.text(value);
    // Characters as people count them, so an emoji is one.
    if (text !== null) return counted([...text].length);
    return isNode(value) && isContainer(this.doc, value.node) ? counted(this.doc.count[value.node]) : NOTHING;
  }

  equal(a: Value, b: Value): boolean {
    if (a === NOTHING || b === NOTHING) return a === b;
    if (isNode(a) && isNode(b)) return equalNodes(this.doc, a.node, this.doc, b.node);
    if (isNode(b)) return this.equal(b, a);
    if (a instanceof Numeral) return b instanceof Numeral && compareNumbers(a.written, b.written) === 0;
    if (!isNode(a)) return a === b;
    const { doc } = this;
    const { node } = a;
    const literal = b as Literal;
    switch (doc.kind[node]) {
      case TEXT:
        return typeof literal === "string" && textOf(doc, node) === literal;
      case NUMBER:
        return literal instanceof Numeral && compareNumbers(doc.text.slice(doc.start[node], doc.end[node]), literal.written) === 0;
      case TRUE:
        return literal === true;
      case FALSE:
        return literal === false;
      case NULL:
        return literal === null;
      default:
        return false;
    }
  }

  compare(op: string, a: Value, b: Value): boolean {
    if (op === "==") return this.equal(a, b);
    if (op === "!=") return !this.equal(a, b);
    // RFC 9535: "<=" and ">=" also hold for equal values of any kind, even for two missing ones.
    if ((op === "<=" || op === ">=") && this.equal(a, b)) return true;
    const x = this.text(a);
    const y = this.text(b);
    if (x !== null && y !== null) return op[0] === "<" ? x < y : x > y;
    const m = this.number(a);
    const n = this.number(b);
    if (m === null || n === null) return false;
    const order = compareNumbers(m, n);
    return op[0] === "<" ? order < 0 : order > 0;
  }

  /** A number as written, or null for anything else. */
  number(value: Value): string | null {
    if (value instanceof Numeral) return value.written;
    if (!isNode(value) || this.doc.kind[value.node] !== NUMBER) return null;
    return this.doc.text.slice(this.doc.start[value.node], this.doc.end[value.node]);
  }
}

export interface Matches {
  nodes: Int32Array;
  /** Cut off at the limit. */
  truncated: boolean;
  /** `$.list.length` and the like: a number that is not a value of the document. */
  computed: number[] | null;
}

/** Answer a JSONPath expression (RFC 9535, plus =~ for regular expressions and .length) with values of the index. */
export function query(doc: DocIndex, expression: string): Matches {
  const steps = new Parser(expression).query();
  if (!doc.length) return { nodes: new Int32Array(0), truncated: false, computed: null };
  const evaluator = new Evaluator(doc);
  const nodes = evaluator.run(steps, [0]);
  const last = steps[steps.length - 1];
  if (!nodes.length && last && !last.recursive && last.selectors.length === 1 && last.selectors[0].kind === "name" && last.selectors[0].name === "length") {
    const lists = evaluator.run(steps.slice(0, -1), [0]).filter((node) => doc.kind[node] === ARRAY);
    if (lists.length) return { nodes: new Int32Array(0), truncated: evaluator.truncated, computed: lists.map((node) => doc.count[node]) };
  }
  return { nodes: Int32Array.from(nodes), truncated: evaluator.truncated, computed: null };
}

/** Whether something typed into the find field is a path rather than words. */
export const looksLikePath = (typed: string) => /^\s*\$/.test(typed);

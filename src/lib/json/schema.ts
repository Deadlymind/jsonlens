import { hashDocument, type Hashes } from "./diff";
import { toPointer, type PathSegment } from "./paths";
import { compareNumbers, decimal, equalNodes } from "./query";
import { ARRAY, FALSE, NULL, NUMBER, OBJECT, TEXT, TRUE, childAt, childrenOf, nameOf, nodeAtPath, rawOf, scan, textOf, type DocIndex } from "./scan";
import { format } from "./write";

export type TypeName = "object" | "array" | "string" | "integer" | "number" | "boolean" | "null";

type Json = null | boolean | number | string | Json[] | { [name: string]: Json };
type SchemaObject = { [name: string]: Json };

// ---- formats ----

const DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i;

function isDate(text: string): boolean {
  const found = DATE.exec(text);
  if (!found) return false;
  const [, year, month, day] = found.map(Number);
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const FORMATS: Record<string, (text: string) => boolean> = {
  "date-time": (text) => /^.{10}[Tt ]/.test(text) && isDate(text.slice(0, 10)) && TIME.test(text.slice(11)),
  date: isDate,
  time: (text) => TIME.test(text),
  uuid: (text) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text),
  email: (text) => /^[^\s@"(),:;<>[\\\]]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text),
  ipv4: (text) => /^((25[0-5]|2[0-4]\d|1?\d?\d)(\.|$)){4}$/.test(text) && !text.endsWith("."),
  ipv6: (text) => text.includes(":") && /^[0-9a-f:.]+$/i.test(text) && URL.canParse(`http://[${text}]`),
  uri: (text) => /^[a-z][a-z0-9+.-]*:\S+$/i.test(text) && !/["<>\\^`{|}]/.test(text),
  hostname: (text) => text.length < 254 && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(text),
  regex: (text) => {
    try {
      return Boolean(new RegExp(text, "u"));
    } catch {
      return false;
    }
  },
};
/** Formats that are looked for in data. The others would match too much by accident. */
const TELLING = ["date-time", "date", "uuid", "email", "ipv4", "uri"];

// ---- describe data with a schema ----

export interface InferOptions {
  /** Recognise dates, addresses and the like. */
  formats: boolean;
  /** A text that only ever takes a few values becomes a list of choices. */
  choices: boolean;
  /** Refuse names that do not occur in the data. */
  closed: boolean;
}

interface Seen {
  texts: number;
  formats: string[] | null;
  /** Different texts, as long as there are few. */
  choices: Map<string, number> | null;
  integers: number;
  numbers: number;
  bools: number;
  nulls: number;
  objects: number;
  members: Map<string, { seen: Seen; count: number }>;
  arrays: number;
  items: Seen | null;
}

const nothingSeen = (): Seen => ({ texts: 0, formats: null, choices: new Map(), integers: 0, numbers: 0, bools: 0, nulls: 0, objects: 0, members: new Map(), arrays: 0, items: null });

/** 5, 5.0 and 5e2 are whole numbers, 5.1 and 5e-1 are not. */
export const isWhole = (written: string) => decimal(written).exponent >= 0;

function look(doc: DocIndex, node: number, seen: Seen) {
  const kind = doc.kind[node];
  const stop = node + doc.size[node];
  if (kind === OBJECT) {
    seen.objects++;
    const once = new Set<string>();
    for (let child = node + 1; child < stop; child += doc.size[child]) {
      const name = nameOf(doc, child) as string;
      let member = seen.members.get(name);
      if (!member) seen.members.set(name, (member = { seen: nothingSeen(), count: 0 }));
      if (!once.has(name)) member.count++;
      once.add(name);
      look(doc, child, member.seen);
    }
  } else if (kind === ARRAY) {
    seen.arrays++;
    seen.items ??= nothingSeen();
    for (let child = node + 1; child < stop; child += doc.size[child]) look(doc, child, seen.items);
  } else if (kind === TEXT) {
    const text = textOf(doc, node);
    seen.texts++;
    if (seen.texts === 1) seen.formats = TELLING.filter((format) => FORMATS[format](text));
    else if (seen.formats?.length) seen.formats = seen.formats.filter((format) => FORMATS[format](text));
    if (seen.choices) {
      seen.choices.set(text, (seen.choices.get(text) ?? 0) + 1);
      if (seen.choices.size > 12 || text.length > 40) seen.choices = null;
    }
  } else if (kind === NUMBER) {
    if (isWhole(rawOf(doc, node))) seen.integers++;
    else seen.numbers++;
  } else if (kind === NULL) seen.nulls++;
  else seen.bools++;
}

const listed = (words: readonly string[]) => `[${words.map((word) => JSON.stringify(word)).join(",")}]`;

/** The members of the schema as JSON text. In text a name such as 10 keeps its place, in an object it would move to the front. */
function describeSeen(seen: Seen, options: InferOptions): string[] {
  const types: TypeName[] = [];
  if (seen.objects) types.push("object");
  if (seen.arrays) types.push("array");
  if (seen.texts) types.push("string");
  if (seen.numbers) types.push("number");
  else if (seen.integers) types.push("integer");
  if (seen.bools) types.push("boolean");
  if (seen.nulls) types.push("null");
  const out: string[] = [];
  if (types.length) out.push(`"type":${types.length === 1 ? JSON.stringify(types[0]) : listed(types)}`);
  if (seen.texts) {
    const [format] = seen.formats ?? [];
    const few = options.choices && seen.choices !== null && seen.texts >= 6 && seen.choices.size <= seen.texts / 3 && seen.choices.size > 1;
    if (options.formats && format) out.push(`"format":${JSON.stringify(format)}`);
    else if (few && seen.choices && types.length === 1) out.push(`"enum":${listed([...seen.choices.keys()].sort())}`);
  }
  if (seen.objects) {
    const members = [...seen.members];
    if (members.length) out.push(`"properties":{${members.map(([name, member]) => `${JSON.stringify(name)}:{${describeSeen(member.seen, options).join(",")}}`).join(",")}}`);
    const required = members.filter(([, member]) => member.count === seen.objects).map(([name]) => name);
    if (required.length) out.push(`"required":${listed(required)}`);
    if (options.closed) out.push('"additionalProperties":false');
  }
  if (seen.arrays && seen.items) {
    const items = describeSeen(seen.items, options);
    if (items.length) out.push(`"items":{${items.join(",")}}`);
  }
  return out;
}

/** A JSON Schema (draft 2020-12) that fits the data, as text. */
export function schemaText(doc: DocIndex, node = 0, options: InferOptions = { formats: true, choices: true, closed: false }): string {
  const seen = nothingSeen();
  look(doc, node, seen);
  return format(scan(`{${['"$schema":"https://json-schema.org/draft/2020-12/schema"', ...describeSeen(seen, options)].join(",")}}`), "2");
}

// ---- check data against a schema ----

export interface Fault {
  /** The value that does not fit. */
  node: number;
  rule: string;
  /** Pointer to the rule in the schema. */
  at: string;
  expected?: TypeName[];
  actual?: TypeName;
  /** A limit, a pattern, a format or a list of choices, ready to be shown. */
  wanted?: string;
  count?: number;
  has?: number;
  name?: string;
  other?: string;
  /** For "one of these forms": what is wrong with the form that comes closest. */
  because?: Fault[];
}

export interface Checked {
  faults: Fault[];
  /** All of them, also when the list was cut off. */
  total: number;
  /** Rules of the schema that this checker does not know, so that nobody relies on them. */
  skipped: string[];
  /** Mistakes in the schema itself. */
  problems: { at: string; what: "pattern" | "reference" | "address" | "type"; text: string }[];
}

const KNOWN = new Set(
  ("$schema $id $ref $defs $anchor $comment $dynamicRef $dynamicAnchor $vocabulary id definitions title description default examples deprecated readOnly writeOnly " +
    "type enum const minimum maximum exclusiveMinimum exclusiveMaximum multipleOf minLength maxLength pattern format contentEncoding contentMediaType contentSchema " +
    "items prefixItems additionalItems minItems maxItems uniqueItems contains minContains maxContains " +
    "properties patternProperties additionalProperties propertyNames required minProperties maxProperties dependentRequired dependentSchemas dependencies " +
    "allOf anyOf oneOf not if then else").split(" "),
);
const TYPES = new Set<string>(["object", "array", "string", "integer", "number", "boolean", "null"]);

const typeOfNode = (doc: DocIndex, node: number): TypeName => {
  switch (doc.kind[node]) {
    case OBJECT:
      return "object";
    case ARRAY:
      return "array";
    case TEXT:
      return "string";
    case NUMBER:
      return isWhole(rawOf(doc, node)) ? "integer" : "number";
    case TRUE:
    case FALSE:
      return "boolean";
    default:
      return "null";
  }
};

const isSchema = (value: Json | undefined): value is SchemaObject | boolean => typeof value === "boolean" || (typeof value === "object" && value !== null && !Array.isArray(value));
const isObject = (value: Json | undefined): value is SchemaObject => typeof value === "object" && value !== null && !Array.isArray(value);
/** The beginning of a value as it is written in the schema. */
const shown = (schema: DocIndex, node: number) => {
  const text = schema.kind[node] > ARRAY ? rawOf(schema, node) : format(schema, "min", { node });
  return text.length > 60 ? `${text.slice(0, 60).replace(/[\uD800-\uDBFF]$/, "")}…` : text;
};

const MAX_FAULTS = 1000;

class Checker {
  private patterns = new Map<string, RegExp | null>();
  private active = new Set<string>();
  private ids = new Map<object, number>();
  private anchors: Map<string, SchemaObject> | null = null;
  private hashes: Hashes | null = null;
  skipped = new Set<string>();
  problems: Checked["problems"] = [];

  constructor(
    private doc: DocIndex,
    private schema: Schema,
  ) {}

  /** Where the value of a rule stands in the text of the schema: numbers count as they are written there, not as a double. */
  private literal(schema: SchemaObject, rule: string): number {
    const at = this.schema.places.get(schema);
    return at === undefined ? -1 : childAt(this.schema.doc, at, rule);
  }

  private problem(at: string, what: Checked["problems"][number]["what"], text: string) {
    if (this.problems.length < 50 && !this.problems.some((one) => one.at === at && one.text === text)) this.problems.push({ at, what, text });
  }

  private pattern(source: string, at: string): RegExp | null {
    let made = this.patterns.get(source);
    if (made === undefined) {
      made = null;
      for (const flags of ["u", ""]) {
        try {
          made = new RegExp(source, flags);
          break;
        } catch {
          // Patterns written for other languages often work without the strict mode.
        }
      }
      this.patterns.set(source, made);
    }
    if (!made) this.problem(at, "pattern", source);
    return made;
  }

  private isEqual(node: number, literal: number): boolean {
    return equalNodes(this.doc, node, this.schema.doc, literal);
  }

  private follow(ref: string, at: string): SchemaObject | boolean | null {
    if (!ref.startsWith("#")) {
      this.problem(at, "address", ref);
      return null;
    }
    let target: Json | undefined = this.schema.root;
    let place = ref.slice(1);
    try {
      place = decodeURIComponent(place);
    } catch {
      // A stray % is no escape: take the reference as it stands there.
    }
    if (place.startsWith("/")) {
      for (const part of place.split("/").slice(1)) {
        const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
        target = Array.isArray(target) ? target[Number(key)] : isObject(target) && Object.hasOwn(target, key) ? target[key] : undefined;
      }
    } else if (place) {
      this.anchors ??= collectAnchors(this.schema.root);
      target = this.anchors.get(place);
    }
    if (isSchema(target)) return target;
    this.problem(at, "reference", ref);
    return null;
  }

  /** All faults of one value, and of everything in it. */
  check(node: number, schema: Json, at: string): Fault[] {
    if (schema === true) return [];
    if (schema === false) return [{ node, rule: "false", at }];
    if (!isObject(schema)) return [];
    // A schema that refers to itself for the same value would never end.
    let id = this.ids.get(schema);
    if (id === undefined) this.ids.set(schema, (id = this.ids.size));
    const key = `${id}:${node}`;
    if (this.active.has(key)) return [];
    this.active.add(key);
    const faults: Fault[] = [];
    try {
      this.rules(node, schema, at, faults);
    } finally {
      this.active.delete(key);
    }
    return faults;
  }

  private rules(node: number, schema: SchemaObject, at: string, faults: Fault[]) {
    const { doc } = this;
    const kind = doc.kind[node];
    const say = (rule: string, more: Partial<Fault> = {}) => faults.push({ node, rule, at: `${at}/${rule}`, ...more });
    for (const rule of Object.keys(schema)) if (!KNOWN.has(rule) && !rule.startsWith("x-")) this.skipped.add(rule);

    const ref = schema.$ref ?? schema.$dynamicRef;
    if (typeof ref === "string") {
      const target = this.follow(ref, `${at}/$ref`);
      if (target !== null) faults.push(...this.check(node, target, `${at}/$ref`));
    }

    if (schema.type !== undefined) {
      const wanted = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((type): type is TypeName => {
        const known = typeof type === "string" && TYPES.has(type);
        if (!known) this.problem(`${at}/type`, "type", typeof type === "string" ? `"${type}"` : shown(this.schema.doc, this.literal(schema, "type")));
        return known;
      });
      const actual = typeOfNode(doc, node);
      if (wanted.length && !wanted.includes(actual) && !(actual === "integer" && wanted.includes("number"))) {
        say("type", { expected: wanted, actual });
        // The other rules are about another type of value: they would only repeat the same news.
        return;
      }
    }
    if (Array.isArray(schema.enum)) {
      const choices = childrenOf(this.schema.doc, this.literal(schema, "enum"));
      if (!choices.some((choice) => this.isEqual(node, choice))) say("enum", { wanted: choices.slice(0, 12).map((choice) => shown(this.schema.doc, choice)).join(", ") + (choices.length > 12 ? ", …" : "") });
    }
    if (schema.const !== undefined) {
      const wanted = this.literal(schema, "const");
      if (!this.isEqual(node, wanted)) say("const", { wanted: shown(this.schema.doc, wanted) });
    }

    if (kind === NUMBER) this.numbers(node, schema, say);
    else if (kind === TEXT) this.texts(node, schema, at, say);
    else if (kind === ARRAY) this.lists(node, schema, at, faults, say);
    else if (kind === OBJECT) this.objects(node, schema, at, faults, say);

    this.combinations(node, schema, at, faults, say);
  }

  private numbers(node: number, schema: SchemaObject, say: (rule: string, more?: Partial<Fault>) => void) {
    const written = rawOf(this.doc, node);
    /** A limit as it is written in the schema. Draft 4 had true and false for the exclusive ones. */
    const limit = (rule: string) => (typeof schema[rule] === "number" ? rawOf(this.schema.doc, this.literal(schema, rule)) : null);
    const against = (rule: string, breaks: (order: number) => boolean, name = rule) => {
      const wanted = limit(rule);
      if (wanted !== null && breaks(compareNumbers(written, wanted))) say(name, { wanted });
    };
    if (schema.exclusiveMinimum === true) against("minimum", (order) => order <= 0, "exclusiveMinimum");
    else against("minimum", (order) => order < 0);
    if (schema.exclusiveMaximum === true) against("maximum", (order) => order >= 0, "exclusiveMaximum");
    else against("maximum", (order) => order > 0);
    against("exclusiveMinimum", (order) => order <= 0);
    against("exclusiveMaximum", (order) => order >= 0);
    const step = limit("multipleOf");
    if (step !== null && compareNumbers(step, "0") > 0 && !isMultiple(written, step)) say("multipleOf", { wanted: step });
  }

  private texts(node: number, schema: SchemaObject, at: string, say: (rule: string, more?: Partial<Fault>) => void) {
    const text = textOf(this.doc, node);
    if (typeof schema.minLength === "number" || typeof schema.maxLength === "number") {
      const has = [...text].length;
      if (typeof schema.minLength === "number" && has < schema.minLength) say("minLength", { count: schema.minLength, has });
      if (typeof schema.maxLength === "number" && has > schema.maxLength) say("maxLength", { count: schema.maxLength, has });
    }
    if (typeof schema.pattern === "string") {
      const pattern = this.pattern(schema.pattern, `${at}/pattern`);
      if (pattern && !pattern.test(text)) say("pattern", { wanted: schema.pattern });
    }
    if (typeof schema.format === "string") {
      const test = FORMATS[schema.format];
      if (!test) this.skipped.add(`format: ${schema.format}`);
      else if (!test(text)) say("format", { wanted: schema.format });
    }
  }

  private lists(node: number, schema: SchemaObject, at: string, faults: Fault[], say: (rule: string, more?: Partial<Fault>) => void) {
    const { doc } = this;
    const items = childrenOf(doc, node);
    if (typeof schema.minItems === "number" && items.length < schema.minItems) say("minItems", { count: schema.minItems, has: items.length });
    if (typeof schema.maxItems === "number" && items.length > schema.maxItems) say("maxItems", { count: schema.maxItems, has: items.length });
    // Before 2020-12 a list under `items` meant one schema per position.
    const front = Array.isArray(schema.prefixItems) ? schema.prefixItems : Array.isArray(schema.items) ? schema.items : [];
    const named = Array.isArray(schema.prefixItems) ? "prefixItems" : "items";
    const rest = Array.isArray(schema.items) ? schema.additionalItems : schema.items;
    items.forEach((item, k) => {
      if (k < front.length) faults.push(...this.check(item, front[k], `${at}/${named}/${k}`));
      else if (rest !== undefined) faults.push(...this.check(item, rest, `${at}/${Array.isArray(schema.items) ? "additionalItems" : "items"}`));
    });
    if (schema.uniqueItems === true) {
      // Equal values have equal hashes, however they are written. The others need no look at all.
      const { a, b } = (this.hashes ??= hashDocument(doc));
      const seen = new Map<string, number[]>();
      items.forEach((item, k) => {
        const group = `${a[item]}:${b[item]}`;
        const others = seen.get(group) ?? [];
        const twin = others.find((other) => equalNodes(doc, items[other], doc, item));
        if (twin !== undefined) faults.push({ node: item, rule: "uniqueItems", at: `${at}/uniqueItems`, other: String(twin) });
        else others.push(k);
        seen.set(group, others);
      });
    }
    if (schema.contains !== undefined) {
      const found = items.filter((item) => this.check(item, schema.contains, `${at}/contains`).length === 0).length;
      const least = typeof schema.minContains === "number" ? schema.minContains : 1;
      if (found < least) say("contains", { count: least, has: found });
      if (typeof schema.maxContains === "number" && found > schema.maxContains) say("maxContains", { count: schema.maxContains, has: found });
    }
  }

  private objects(node: number, schema: SchemaObject, at: string, faults: Fault[], say: (rule: string, more?: Partial<Fault>) => void) {
    const { doc } = this;
    const members = childrenOf(doc, node);
    const has = (name: string) => childAt(doc, node, name) >= 0;
    if (Array.isArray(schema.required)) for (const name of schema.required) if (typeof name === "string" && !has(name)) say("required", { name });
    if (typeof schema.minProperties === "number" && members.length < schema.minProperties) say("minProperties", { count: schema.minProperties, has: members.length });
    if (typeof schema.maxProperties === "number" && members.length > schema.maxProperties) say("maxProperties", { count: schema.maxProperties, has: members.length });
    const properties = isObject(schema.properties) ? schema.properties : {};
    const patterns = isObject(schema.patternProperties) ? Object.entries(schema.patternProperties) : [];
    for (const child of members) {
      const name = nameOf(doc, child) as string;
      let matched = false;
      if (Object.hasOwn(properties, name)) {
        matched = true;
        faults.push(...this.check(child, properties[name], `${at}${toPointer(["properties", name])}`));
      }
      for (const [source, inner] of patterns) {
        const place = `${at}${toPointer(["patternProperties", source])}`;
        if (!this.pattern(source, place)?.test(name)) continue;
        matched = true;
        faults.push(...this.check(child, inner, place));
      }
      if (!matched && schema.additionalProperties !== undefined) {
        if (schema.additionalProperties === false) faults.push({ node: child, rule: "additionalProperties", at: `${at}/additionalProperties`, name });
        else faults.push(...this.check(child, schema.additionalProperties, `${at}/additionalProperties`));
      }
      if (schema.propertyNames !== undefined) {
        const alone = new Checker(scan(JSON.stringify(name)), this.schema);
        if (alone.check(0, schema.propertyNames, `${at}/propertyNames`).length) faults.push({ node: child, rule: "propertyNames", at: `${at}/propertyNames`, name });
      }
    }
    for (const rule of ["dependentRequired", "dependentSchemas", "dependencies"]) {
      const wanted = schema[rule];
      if (!isObject(wanted)) continue;
      for (const [name, needs] of Object.entries(wanted)) {
        if (!has(name)) continue;
        if (Array.isArray(needs)) {
          for (const other of needs) if (typeof other === "string" && !has(other)) say("dependentRequired", { name: other, other: name });
        } else faults.push(...this.check(node, needs, `${at}${toPointer([rule, name])}`));
      }
    }
  }

  private combinations(node: number, schema: SchemaObject, at: string, faults: Fault[], say: (rule: string, more?: Partial<Fault>) => void) {
    if (Array.isArray(schema.allOf)) schema.allOf.forEach((part, k) => faults.push(...this.check(node, part, `${at}/allOf/${k}`)));
    for (const rule of ["anyOf", "oneOf"] as const) {
      const forms = schema[rule];
      if (!Array.isArray(forms) || !forms.length) continue;
      const results = forms.map((form, k) => this.check(node, form, `${at}/${rule}/${k}`));
      const fits = results.filter((result) => !result.length).length;
      if (fits === 1 || (fits > 1 && rule === "anyOf")) continue;
      if (fits > 1) say("oneOfSeveral", { count: fits });
      else {
        // The form that comes closest: right type, and the fewest things wrong with it.
        const wrongType = (result: Fault[]) => (result.some((fault) => fault.node === node && fault.rule === "type") ? 1000 : 0);
        const best = [...results].sort((a, b) => a.length + wrongType(a) - (b.length + wrongType(b)))[0];
        say(rule, { count: forms.length, because: best.slice(0, 5) });
      }
    }
    if (schema.not !== undefined && !this.check(node, schema.not, `${at}/not`).length) say("not");
    if (schema.if !== undefined) {
      const branch = this.check(node, schema.if, `${at}/if`).length ? "else" : "then";
      if (schema[branch] !== undefined) faults.push(...this.check(node, schema[branch], `${at}/${branch}`));
    }
  }
}

/** A schema as values to walk through, and where each of its objects and lists stands in the text. */
interface Schema {
  doc: DocIndex;
  root: Json;
  places: Map<object, number>;
}

function readSchema(doc: DocIndex): Schema {
  const places = new Map<object, number>();
  const read = (node: number): Json => {
    if (doc.kind[node] > ARRAY) return JSON.parse(rawOf(doc, node)) as Json;
    const children = childrenOf(doc, node);
    let made: Json[] | SchemaObject;
    if (doc.kind[node] === ARRAY) made = children.map(read);
    else {
      made = {};
      for (const child of children) Object.defineProperty(made, nameOf(doc, child) as string, { value: read(child), enumerable: true, writable: true, configurable: true });
    }
    places.set(made, node);
    return made;
  };
  return { doc, root: read(0), places };
}

function collectAnchors(root: Json): Map<string, SchemaObject> {
  const found = new Map<string, SchemaObject>();
  const stack: Json[] = [root];
  while (stack.length) {
    const value = stack.pop();
    if (Array.isArray(value)) stack.push(...value);
    else if (isObject(value)) {
      for (const key of ["$anchor", "$dynamicAnchor"]) if (typeof value[key] === "string") found.set(value[key], value);
      // Draft 6 and 7 wrote anchors as "$id": "#name".
      if (typeof value.$id === "string" && value.$id.startsWith("#")) found.set(value.$id.slice(1), value);
      stack.push(...Object.values(value));
    }
  }
  return found;
}

/** Exact, so that 0.3 is a multiple of 0.1. */
function isMultiple(written: string, step: string): boolean {
  const a = decimal(written);
  const b = decimal(step);
  if (a.digits === "") return true;
  const low = Math.min(a.exponent, b.exponent);
  if (Math.max(a.exponent, b.exponent) - low > 400) return false;
  return BigInt(a.digits + "0".repeat(a.exponent - low)) % BigInt(b.digits + "0".repeat(b.exponent - low)) === BigInt(0);
}

/** Check a document against a schema. The schema is an index too: it must be valid JSON, and an object or true/false. */
export function checkDocument(doc: DocIndex, schema: DocIndex, limit = MAX_FAULTS): Checked {
  const read = readSchema(schema);
  const checker = new Checker(doc, read);
  const faults = doc.length ? checker.check(0, read.root, "#") : [];
  const seen = new Set<string>();
  // The same rule can be reached in two ways, for instance through allOf and $ref.
  const once = faults.filter((fault) => {
    const key = `${fault.node}:${fault.rule}:${fault.name ?? ""}:${fault.wanted ?? ""}`;
    return !seen.has(key) && Boolean(seen.add(key));
  });
  once.sort((a, b) => a.node - b.node);
  return { faults: once.slice(0, limit), total: once.length, skipped: [...checker.skipped].sort(), problems: checker.problems };
}

/** Where a rule stands in the schema text, for jumping to it. References are followed only up to their name. */
export function ruleNode(schema: DocIndex, at: string): number {
  const path: PathSegment[] = [];
  let best = 0;
  for (const part of at.split("/").slice(1)) {
    path.push(part.replaceAll("~1", "/").replaceAll("~0", "~"));
    const node = nodeAtPath(schema, path);
    if (node < 0) break;
    best = node;
  }
  return best;
}

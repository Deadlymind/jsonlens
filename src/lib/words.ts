import { locale, plural, t } from "../i18n";
import type { Note } from "./json/notes";
import { toDotPath, type PathSegment } from "./json/paths";
import { inEnglish, type Said } from "./json/said";
import { ARRAY, FALSE, NULL, NUMBER, OBJECT, TEXT, TRUE } from "./json/scan";
import type { Fault, TypeName } from "./json/schema";
import type { Trouble } from "./protocol";

// The engine says what it has to say as a sentence with places for the words of the document.
// The functions here turn it into the language of the page.

export const numberLabel = (value: number, digits = 0) => value.toLocaleString(locale(), { maximumFractionDigits: digits });

/** A number of the document with all of its digits. */
export function exactLabel(written: string): string {
  if (written.length > 40 || /[eE]/.test(written)) return written;
  if (written.replace(/\D/g, "").length <= 15) return numberLabel(Number(written), 15);
  // Newer browsers format a text digit by digit, older ones would round it.
  const exact = new Intl.NumberFormat("en", { useGrouping: false, maximumFractionDigits: 20 }).format(written as unknown as number);
  return exact === written.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") ? new Intl.NumberFormat(locale(), { maximumFractionDigits: 20 }).format(written as unknown as number) : written;
}

/** A number that was worked out, rounded so that it can be read. */
export const roundLabel = (value: number) => (Math.abs(value) < 1 ? value.toLocaleString(locale(), { maximumSignificantDigits: 3 }) : numberLabel(value, 3));

export function sizeLabel(bytes: number): string {
  const step = bytes < 1000 ? 0 : bytes < 1_000_000 ? 1 : 2;
  const value = bytes / 1000 ** step;
  return new Intl.NumberFormat(locale(), {
    style: "unit",
    unit: (["byte", "kilobyte", "megabyte"] as const)[step],
    unitDisplay: step ? "short" : "long",
    maximumFractionDigits: step && value < 100 ? 1 : 0,
  }).format(value);
}

export function shareLabel(share: number): string {
  const format = (part: number) => new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: part > 0 && part < 0.1 ? 1 : 0 }).format(part);
  // What is there must not look like nothing, and what is missing must not look like everything.
  return share > 0 && share < 0.0005 ? t("less than {share}", { share: format(0.001) }) : share < 1 && share >= 0.995 ? new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 1, roundingMode: "trunc" } as Intl.NumberFormatOptions).format(share) : format(share);
}

export const timeLabel = (ms: number) => t("{count} ms", { count: numberLabel(ms, ms < 10 ? 1 : 0) });

export const listLabel = (words: readonly string[]) => new Intl.ListFormat(locale()).format(words);

const COMMAS: Record<string, string> = { ar: "، ", ur: "، ", ja: "、", zh: "、" };

/** Facts about one thing, side by side and without an "and". */
export const factsLabel = (facts: readonly string[]) => facts.join(COMMAS[locale().slice(0, 2)] ?? ", ");

/** A number with its noun, and whatever else the sentence has places for. The number is written the way the language does it. */
export const countLabel = (n: number, one: string, other: string, more: { plus?: boolean; vars?: Record<string, string> } = {}) =>
  plural(n, one, other, { ...more.vars, count: numberLabel(n) + (more.plus ? "+" : "") });

export function placeLabel(line: number, column?: number): string {
  return t(column === undefined ? "Line {line}" : "Line {line}, column {column}", { line: numberLabel(line), column: column === undefined ? "" : numberLabel(column) });
}

/** How many things a container holds. */
export const holdsLabel = (kind: number, count: number) => (kind === ARRAY ? countLabel(count, "{count} item", "{count} items") : countLabel(count, "{count} key", "{count} keys"));

export function kindLabel(kind: number): string {
  switch (kind) {
    case OBJECT:
      return t("object");
    case ARRAY:
      return t("list");
    case TEXT:
      return t("text");
    case NUMBER:
      return t("number");
    case TRUE:
    case FALSE:
      return t("true or false");
    case NULL:
      return t("null");
    default:
      return t("missing");
  }
}

/** What a path is called where there is no room for symbols. */
export const pathLabel = (path: readonly PathSegment[]) => (path.length ? toDotPath(path) : t("whole document"));

// ---- messages of the engine ----

/** A sentence of the engine in the language of the page. What comes from the document stays as it is. */
export const say = ({ key, vars }: Said): string => t(key, vars);

/** The YAML parser speaks English only. In every other language its code decides what to say. */
function sayYaml(code: string, original: string): string {
  if (locale() === "en") return original;
  switch (code) {
    case "RESOURCE_EXHAUSTION":
      return t("This document is too large or too deeply nested for the browser to process.");
    case "DUPLICATE_KEY":
      return t("YAML keys must be unique");
    case "BAD_INDENT":
    case "TAB_AS_INDENT":
      return t("Check the YAML indentation. Use spaces instead of tabs.");
    case "BAD_DQ_ESCAPE":
      return t("Invalid YAML escape sequence");
    case "MISSING_CHAR":
      return t("A character is missing in the YAML document");
    case "ALIAS_PROPS":
    case "BAD_ALIAS":
    case "MULTIPLE_ANCHORS":
      return t("Check the YAML anchors and aliases");
    case "TAG_RESOLVE_FAILED":
    case "MULTIPLE_TAGS":
    case "BAD_DIRECTIVE":
    case "BAD_PROP_ORDER":
      return t("Check the YAML tags and directives");
    case "NON_STRING_KEY":
    case "BLOCK_AS_IMPLICIT_KEY":
    case "MULTILINE_IMPLICIT_KEY":
    case "KEY_OVER_1024_CHARS":
      return t("Invalid YAML key");
    default:
      return `${t("Invalid YAML syntax")} (${code})`;
  }
}

/** What went wrong and where. */
export function sayTrouble({ said, code, fault, line, column }: Trouble): string {
  const message = code ? sayYaml(code, inEnglish(said)) : say(said);
  const place = fault ?? (line === undefined ? null : { line, column });
  return place ? `${placeLabel(place.line, place.column)}: ${message}` : message;
}

/** What a conversion could not carry over exactly. */
export function sayNote({ kind, count, was, now }: Note): string {
  switch (kind) {
    case "rows":
      return t("The rows are the list “{name}”.", { name: was });
    case "beside":
      return countLabel(count, "Only the list “{name}” is written. “{other}” beside it is left out.", "Only the list “{name}” is written. {count} other keys beside it are left out, “{other}” among them.", { vars: { name: was, other: now } });
    case "oneRow":
      return t("The document is not a list, so it became a single row.");
    case "doubled":
      return t("“{name}” is there more than once in the same object. Only the last value is written.", { name: was });
    case "missing":
      return t("Some rows have no “{name}”. Their cells are empty, just as they are for null.", { name: was });
    case "noNames":
      return t("The rows are lists without names, so the file has no line with names.");
    case "single":
      return t("Rows that are a single value stand in the column “{name}”.", { name: was });
    case "names":
      return t("The column name “{name}” can be read in two ways, so the file may come back with other keys.", { name: was });
    case "looksLike":
      return countLabel(count, "The text {example} looks like JSON. Read again, it becomes a list or an object.", "{count} texts look like JSON, for example {example}. Read again, they become lists or objects.", { vars: { example: was } });
    case "together":
      return t("There would be more than {count} columns, so lists and objects stay together in one cell, as JSON.", { count: numberLabel(Number(was)) });
    case "documents":
      return countLabel(count, "The file holds {count} YAML documents. They are the items of one list now.", "The file holds {count} YAML documents. They are the items of one list now.");
    case "comments":
      return t("Comments are left out, because JSON has none.");
    case "repeats":
      return t("Values that are used again through an anchor are written out each time.");
    case "numbers":
      return countLabel(count, "One number is written the way JSON has it: {was} became {now}.", "{count} numbers are written the way JSON has them: {was} became {now}, for example.", { vars: { was, now } });
    case "noNumbers":
      return countLabel(count, "JSON has no {was}. It became null.", "JSON has nothing like {was}. {count} such values became null.", { vars: { was } });
    case "tags":
      return t("JSON has no tags, so {name} is left out. The value itself is kept.", { name: was });
    case "bigNames":
      return t("A list or an object is a key here. JSON keys are text, so it became {name}.", { name: now });
    case "twins":
      return t("The key “{name}” is there twice now, once from a number and once from a text. Most programs read only the last one.", { name: was });
    case "renamed":
      return countLabel(count, "One column had no name of its own. It is called “{name}” now.", "{count} columns had no name of their own. The first of them is called “{name}” now.", { vars: { name: now } });
    case "long":
      return countLabel(count, "The long number {example} stays text, so that no program rounds it.", "{count} long numbers stay text, so that no program rounds them, for example {example}.", { vars: { example: was } });
    case "clash":
      return countLabel(count, "In one row “{name}” has a value of its own and nested values too. This row keeps the names of its columns.", "In {count} rows “{name}” has a value of its own and nested values too. These rows keep the names of their columns.", { vars: { name: was } });
    case "tail":
      return countLabel(count, "One empty row at the end is left out.", "{count} empty rows at the end are left out.");
  }
}

// ---- schemas ----

export function typeLabel(type: TypeName): string {
  switch (type) {
    case "object":
      return t("object");
    case "array":
      return t("list");
    case "string":
      return t("text");
    case "integer":
      return t("whole number");
    case "number":
      return t("number");
    case "boolean":
      return t("true or false");
    case "null":
      return t("null");
  }
}

/** A fault that the schema check found, as a sentence. */
export function sayFault(fault: Fault): string {
  const vars = { wanted: fault.wanted ?? "", count: numberLabel(fault.count ?? 0), has: numberLabel(fault.has ?? 0), name: fault.name ?? "", other: fault.other ?? "" };
  switch (fault.rule) {
    case "type":
      return t("Expected: {expected}. Found: {actual}.", { expected: listOr((fault.expected ?? []).map(typeLabel)), actual: fault.actual ? typeLabel(fault.actual) : "" });
    case "enum":
      return t("Must be one of: {wanted}", vars);
    case "const":
      return t("Must be exactly {wanted}", vars);
    case "minimum":
      return t("Must be at least {wanted}", vars);
    case "maximum":
      return t("Must be at most {wanted}", vars);
    case "exclusiveMinimum":
      return t("Must be greater than {wanted}", vars);
    case "exclusiveMaximum":
      return t("Must be less than {wanted}", vars);
    case "multipleOf":
      return t("Must be a multiple of {wanted}", vars);
    case "minLength":
      return t("Too short: needs {count} characters, has {has}", vars);
    case "maxLength":
      return t("Too long: {count} characters are allowed, it has {has}", vars);
    case "pattern":
      return t("Does not match the pattern {wanted}", vars);
    case "format":
      return t("Is not a valid {wanted}", vars);
    case "minItems":
      return t("Too few items: needs {count}, has {has}", vars);
    case "maxItems":
      return t("Too many items: {count} are allowed, it has {has}", vars);
    case "uniqueItems":
      return t("Is the same as item {other}", vars);
    case "contains":
      return t("Too few matching items: needs {count}, has {has}", vars);
    case "maxContains":
      return t("Too many matching items: {count} are allowed, it has {has}", vars);
    case "required":
      return t("“{name}” is missing", vars);
    case "minProperties":
      return t("Too few keys: needs {count}, has {has}", vars);
    case "maxProperties":
      return t("Too many keys: {count} are allowed, it has {has}", vars);
    case "additionalProperties":
      return t("“{name}” is not allowed here", vars);
    case "propertyNames":
      return t("The key “{name}” breaks the rules for keys", vars);
    case "dependentRequired":
      return t("“{name}” is needed as soon as there is “{other}”", vars);
    case "anyOf":
    case "oneOf":
      return t("Fits none of the {count} allowed forms", vars);
    case "oneOfSeveral":
      return t("Fits {count} of the allowed forms, but must fit exactly one", vars);
    case "not":
      return t("Fits a form that is not allowed", vars);
    default:
      return t("Nothing is allowed here");
  }
}

const listOr = (words: readonly string[]) => new Intl.ListFormat(locale(), { type: "disjunction" }).format(words);

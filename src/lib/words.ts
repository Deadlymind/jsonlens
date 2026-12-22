import { locale, plural, t } from "../i18n";
import type { PathSegment } from "./json/paths";
import { toDotPath } from "./json/paths";
import { ARRAY, FALSE, NULL, NUMBER, OBJECT, TEXT, TRUE } from "./json/scan";
import type { Fault, TypeName } from "./json/schema";
import type { Trouble } from "./protocol";

// Everything the engine says is English and may contain a name or a number from the document.
// The functions here turn it into the language of the page.

export const numberLabel = (value: number, digits = 0) => value.toLocaleString(locale(), { maximumFractionDigits: digits });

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

export const shareLabel = (share: number) => new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: share > 0 && share < 0.1 ? 1 : 0 }).format(share);

export const timeLabel = (ms: number) => t("{count} ms", { count: numberLabel(ms, ms < 10 ? 1 : 0) });

export const listLabel = (words: readonly string[]) => new Intl.ListFormat(locale()).format(words);

const COMMAS: Record<string, string> = { ar: "، ", ur: "، ", ja: "、", zh: "、" };

/** Facts about one thing, side by side and without an "and". */
export const factsLabel = (facts: readonly string[]) => facts.join(COMMAS[locale().slice(0, 2)] ?? ", ");

/** A number with its noun. The number is written the way the language does it. */
export function countLabel(n: number, one: string, other: string, more = false): string {
  // Plural selection needs a number. Only format it once the category is known.
  return plural(n, one, other).replace(String(n), numberLabel(n) + (more ? "+" : ""));
}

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

// ---- messages with a word from the document in them ----

const templates = [
  "Invalid escape sequence {token} inside a string",
  'Expected a digit after "-" but found {token}',
  "Unexpected {token}: text values must be wrapped in double quotes",
  "{token} is not valid JSON (use true, false, null or a number)",
  "Unexpected token: did you mean {token}?",
  "Unexpected character {token}",
  "Expected a value but found {token}",
  "Expected a property name in double quotes but found {token}",
  'Expected ":" after the property name but found {token}',
  'Expected "," or "}" but found {token}',
  "Unexpected {token} after the end of the JSON value",
  "Expected a property name but found {token}",
  'Expected ":" after the property name "{token}"',
  'Unexpected "{token}" after the end of the value',
  "Unknown function {token}()",
  'Unexpected "{token}". Strings need quotes inside a filter',
  'Unexpected "{token}"',
  "Unresolved alias (the anchor must be set before the alias): {token}",
].map((key) => {
  const [prefix, suffix] = key.split("{token}");
  return { key, prefix, suffix };
});

const descriptions = new Set(["a line break", "a tab", "a space", "the end of the document"]);

/** A message of the engine in the language of the page. */
export function say(message: string): string {
  const exact = t(message);
  if (exact !== message || locale() === "en") return exact;
  for (const { key, prefix, suffix } of templates) {
    if (message.length > prefix.length + suffix.length && message.startsWith(prefix) && message.endsWith(suffix)) {
      const raw = message.slice(prefix.length, message.length - suffix.length);
      return t(key, { token: descriptions.has(raw) ? t(raw) : raw });
    }
  }
  return message;
}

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
export function sayTrouble(trouble: Trouble): string {
  const message = trouble.code ? sayYaml(trouble.code, trouble.message) : say(trouble.message);
  const place = trouble.fault ?? (trouble.line === undefined ? null : { line: trouble.line, column: trouble.column });
  return place ? `${placeLabel(place.line, place.column)}: ${message}` : message;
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

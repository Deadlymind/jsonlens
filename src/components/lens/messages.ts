import { locale, plural, t } from "@/i18n";
import { formatBytes } from "@/lib/json/transform";

export function numberLabel(value: number) {
  return value.toLocaleString(locale());
}

export function sizeLabel(bytes: number) {
  const original = formatBytes(bytes);
  if (locale() === "en") return original;
  const [amount, unit] = original.split(" ");
  return new Intl.NumberFormat(locale(), {
    style: "unit",
    unit: unit === "B" ? "byte" : unit === "KB" ? "kilobyte" : "megabyte",
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

export function locationLabel(line: number, column?: number) {
  const vars = { line: numberLabel(line), column: column === undefined ? "" : numberLabel(column) };
  return t(column === undefined ? "Line {line}" : "Line {line}, column {column}", vars);
}

export function countLabel(n: number, one: string, other: string, capped = false) {
  // Plural selection needs a number. Only format it once the category is known.
  return plural(n, one, other).replace(String(n), numberLabel(n) + (capped ? "+" : ""));
}

export function containerLabel(count: number, array: boolean) {
  return array
    ? countLabel(count, "{count} item", "{count} items")
    : countLabel(count, "{count} key", "{count} keys");
}

// The worker keeps diagnostics in English so a new locale can re-render the
// current error without re-parsing or resetting the document.
const templates = [
  'Invalid escape sequence {token} inside a string',
  'Expected a digit after "-" but found {token}',
  'Unexpected {token}: text values must be wrapped in double quotes',
  'Unexpected character {token}',
  'Expected a property name in double quotes but found {token}',
  'Expected ":" after the property name but found {token}',
  'Expected "," or "}" but found {token}',
  'Unexpected {token} after the end of the JSON value',
  'Expected a property name but found {token}',
  'Expected ":" after the property name "{token}"',
  'Unexpected "{token}" after the end of the value',
  'Unknown function {token}()',
  'Unexpected "{token}". Strings need quotes inside a filter',
  'Unexpected "{token}"',
  'Used the "{token}" array as the rows.',
  'Unresolved alias (the anchor must be set before the alias): {token}',
].map((key) => {
  const [prefix, suffix] = key.split("{token}");
  return { key, prefix, suffix };
});

const descriptions = new Set(["a line break", "a tab", "a space", "the end of the document"]);

export function diagnostic(message: string) {
  const exact = t(message);
  if (exact !== message || locale() === "en") return exact;
  for (const { key, prefix, suffix } of templates) {
    if (message.startsWith(prefix) && message.endsWith(suffix)) {
      const raw = message.slice(prefix.length, message.length - suffix.length);
      const describe = prefix.endsWith("but found ") || prefix === "Unexpected character " || suffix === " after the end of the JSON value";
      return t(key, { token: describe && descriptions.has(raw) ? t(raw) : raw });
    }
  }
  return message;
}

export function diffText(text: string | null) {
  if (!text || locale() === "en") return text;
  // JSON strings always end with a closing quote, so only these generated
  // suffixes (outside the quoted value) can match.
  return text
    .replace(/(\[ … \]|\{ … \})  ([\d,]+) (?:items?|keys?)$/, (_, mark: string, raw: string) =>
      mark + "  " + containerLabel(Number(raw.replaceAll(",", "")), mark === "[ … ]"))
    .replace(/… \(([\d,]+) characters\)$/, (_, raw: string) =>
      "… (" + countLabel(Number(raw.replaceAll(",", "")), "{count} character", "{count} characters") + ")");
}

export function yamlDiagnostic(code: string, original: string) {
  if (locale() === "en") return original;
  switch (code) {
    case "RESOURCE_EXHAUSTION": return t("This document is too large or too deeply nested for the browser to process.");
    case "DUPLICATE_KEY": return t("YAML keys must be unique");
    case "BAD_INDENT":
    case "TAB_AS_INDENT": return t("Check the YAML indentation. Use spaces instead of tabs.");
    case "BAD_DQ_ESCAPE": return t("Invalid YAML escape sequence");
    case "MISSING_CHAR": return t("A character is missing in the YAML document");
    case "ALIAS_PROPS":
    case "BAD_ALIAS":
    case "MULTIPLE_ANCHORS": return t("Check the YAML anchors and aliases");
    case "TAG_RESOLVE_FAILED":
    case "MULTIPLE_TAGS":
    case "BAD_DIRECTIVE":
    case "BAD_PROP_ORDER": return t("Check the YAML tags and directives");
    case "NON_STRING_KEY":
    case "BLOCK_AS_IMPLICIT_KEY":
    case "MULTILINE_IMPLICIT_KEY":
    case "KEY_OVER_1024_CHARS": return t("Invalid YAML key");
    default: return t("Invalid YAML syntax") + " (" + code + ")";
  }
}

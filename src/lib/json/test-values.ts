// Made-up values for the unit tests. Not part of the app.

/** Small and repeatable random numbers, so that a failure can be found again. */
export function dice(seed: number) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

export function randomValue(roll: () => number, depth = 4): unknown {
  const pick = <T,>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(roll() * list.length))];
  const words = ["", "a", "é", "日本", "😀", 'q"q', "back\\slash", "line\nbreak", "tab\t", "x".repeat(20), "\u0001", "a.b", "0", "name", "id", "yes", "12:30", "- x", "# no", " pad ", "null", "1e5"];
  const chance = roll();
  if (depth > 0 && chance < 0.3) return Array.from({ length: Math.floor(roll() * 5) }, () => randomValue(roll, depth - 1));
  if (depth > 0 && chance < 0.65) {
    const made: Record<string, unknown> = {};
    for (let k = Math.floor(roll() * 5); k > 0; k--) made[pick(words) + k] = randomValue(roll, depth - 1);
    return made;
  }
  return pick<unknown>([pick(words), 0, -1.5, 1e21, 123456, 1.25e-9, true, false, null, pick(words)]);
}

const NAMES = ["", "a", "b", "10", "2", "01", "1e0", "a.b", "a.0", "0", "1", "name", "value", "__proto__", "constructor", " x", "x ", "x y", "é", "😀", "null", "true", "~", "<<", "- a", "# b", "a: b", 'q"q', "back\\slash", "\u2028", "\ud800", "\u0085", "\ufeff", "No.", "St. Gallen", "2.5"];
const TEXTS = ["", " ", "a", "é", "日本", "😀", 'say "hi"', "back\\slash", "one\ntwo", "one\r\ntwo", "\r", "tab\t", " pad ", "12", "12.50", "-0", "1e5", "007", "true", "False", "null", "NULL", "~", "yes", "2026-03-14", "12:30:45", "[1]", "{}", "[x", "a,b", "a;b", "=1+1", "- x", "# no", "a # b", "a: b", "|", ">", "\u2028", "\u2029", "\u0085", "\u007f", "\ufeff", "\ud800", "\u0000", "one\ntwo\n", "\n", "one\n\n", "x".repeat(130)];
const NUMBERS = ["0", "-0", "1", "1.0", "1.10", "-1.50", "12345678901234567890", "9007199254740993", "3.14159265358979323846", "1e400", "1E5", "1e-9", "-2.5e+10", "0.000", "123456.7"];

/** JSON as a text, with all that gets lost on the way through a program: long numbers, odd names in an odd order, odd letters. */
export function randomJson(roll: () => number, depth = 3, twice = false): string {
  const pick = <T,>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(roll() * list.length))];
  /** Sometimes with escapes, sometimes as plain as it can be. */
  const quoted = (text: string) => (roll() < 0.2 ? `"${Array.from({ length: text.length }, (_, k) => `\\u${text.charCodeAt(k).toString(16).padStart(4, "0")}`).join("")}"` : JSON.stringify(text));
  const chance = roll();
  if (depth > 0 && chance < 0.3) return `[${Array.from({ length: Math.floor(roll() * 5) }, () => randomJson(roll, depth - 1, twice)).join(",")}]`;
  if (depth > 0 && chance < 0.7) return randomObject(roll, depth, twice);
  return chance < 0.8 ? pick(NUMBERS) : chance < 0.86 ? pick(["true", "false", "null"]) : quoted(pick(TEXTS));
}

export function randomObject(roll: () => number, depth = 3, twice = false): string {
  const names = new Set<string>();
  const parts: string[] = [];
  for (let k = Math.floor(roll() * 5); k > 0; k--) {
    const name = NAMES[Math.min(NAMES.length - 1, Math.floor(roll() * NAMES.length))];
    if (names.has(name) && !twice) continue;
    names.add(name);
    parts.push(`${JSON.stringify(name)}:${randomJson(roll, depth - 1, twice)}`);
  }
  return `{${parts.join(",")}}`;
}

/**
 * A second reader, written without a look at scan.ts: every number stays as it is written and every name in its place.
 * Two texts with the same result say exactly the same. (1.0 and 1 do not.)
 */
export function exactly(text: string): string {
  let i = 0;
  const out: string[] = [];
  const space = () => {
    while (i < text.length && " \t\r\n".includes(text[i])) i++;
  };
  const word = () => {
    const from = i++;
    while (text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    i++;
    out.push(JSON.stringify(JSON.parse(text.slice(from, i))));
  };
  const value = () => {
    space();
    const open = text[i];
    if (open === '"') return word();
    if (open !== "{" && open !== "[") {
      const [single] = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)/.exec(text.slice(i, i + 400)) ?? [""];
      if (!single) throw new Error(`No value at ${i}: ${text.slice(i, i + 20)}`);
      i += single.length;
      out.push(single);
      return;
    }
    const close = open === "{" ? "}" : "]";
    out.push(open);
    i++;
    space();
    for (let first = true; text[i] !== close; first = false) {
      if (!first) {
        if (text[i++] !== ",") throw new Error(`No comma at ${i}`);
        out.push(",");
        space();
      }
      if (open === "{") {
        word();
        space();
        if (text[i++] !== ":") throw new Error(`No colon at ${i}`);
        out.push(":");
      }
      value();
      space();
    }
    i++;
    out.push(close);
  };
  value();
  space();
  if (i < text.length) throw new Error(`Something is left at ${i}`);
  return out.join("");
}

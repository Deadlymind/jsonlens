/// <reference lib="webworker" />
import { convert } from "./convert";
import { diffJson } from "./diff";
import { JsonPathError, queryJsonPath } from "./jsonpath";
import { getAtPath, toJsonPath } from "./paths";
import { repairJson } from "./repair";
import { largeSample } from "./samples";
import { computeStats, reformat, sortKeys, stringify } from "./transform";
import { TreeEngine } from "./tree";
import type { RequestMap, RequestType, WireRequest, WireResponse } from "./types";
import { parseStrict, type JsonError } from "./validate";

const tree = new TreeEngine();
let docText = "";
let docValue: unknown = undefined;
let docError: JsonError | null = { message: "The document is empty", offset: 0, line: 1, column: 1 };

const MAX_QUERY_VALUES = 2_000;
const MAX_QUERY_CHARS = 2_000_000;

const now = () => performance.now();

type Handlers = { [K in RequestType]: (req: RequestMap[K]["req"]) => RequestMap[K]["res"] };

const handlers: Handlers = {
  load({ text }) {
    const t0 = now();
    docText = text;
    // UTF-8 size without allocating a second copy of a large document.
    const bytes = text.length < 2_000_000 ? new TextEncoder().encode(text).length : utf8Length(text);
    if (text.trim() === "") {
      docValue = undefined;
      docError = { message: "The document is empty", offset: 0, line: 1, column: 1 };
      return { ok: false, bytes, error: docError, tree: tree.clear() };
    }
    const parsed = parseStrict(text);
    if (!parsed.ok) {
      docValue = undefined;
      docError = parsed.error;
      // The previous tree is kept so expansion survives while a document is being edited.
      return { ok: false, bytes, error: parsed.error, tree: tree.getState() };
    }
    docValue = parsed.value;
    docError = null;
    const stats = computeStats(parsed.value);
    return { ok: true, bytes, stats, tree: tree.setDocument(parsed.value, stats.nodes), ms: Math.round(now() - t0) };
  },

  transform({ op, indent }) {
    if (op === "escape") return { ok: true, text: JSON.stringify(docText) };
    if (op === "unescape") {
      const trimmed = docText.trim();
      const candidates = trimmed.startsWith('"') ? [trimmed] : [`"${trimmed.replace(/(^|[^\\])"/g, '$1\\"')}"`, trimmed];
      for (const c of candidates) {
        try {
          const v: unknown = JSON.parse(c);
          if (typeof v === "string") return { ok: true, text: v };
        } catch {
          // try the next candidate
        }
      }
      return { ok: false, error: { message: "This is not an escaped JSON string. Unescape expects text such as \"{\\\"a\\\":1}\"." } };
    }
    if (op === "repair") {
      try {
        const { value, fixes } = repairJson(docText);
        const text = stringify(value, indent === "min" ? "2" : indent);
        return { ok: true, text, note: fixes.length ? fixes.join(", ") : "nothing needed fixing, reformatted only" };
      } catch (err) {
        if (err && typeof err === "object" && "line" in err) return { ok: false, error: err as JsonError };
        throw err;
      }
    }
    if (docError) return { ok: false, error: docError };
    // Format and Minify only move whitespace in the text; rebuilding it from parsed values would round
    // long numbers, rewrite 1.0 as 1 and reorder keys.
    if (op !== "sort") return { ok: true, text: reformat(docText, op === "minify" ? "min" : indent) };
    return { ok: true, text: stringify(sortKeys(docValue), indent) };
  },

  rows: ({ start, end }) => tree.getRows(start, end),
  toggle: ({ index }) => tree.toggle(index),
  expandAll: () => tree.expandToDepth(Infinity),
  expandDepth: ({ depth }) => tree.expandToDepth(depth),
  search: ({ query }) => tree.search(query),
  reveal: ({ match }) => tree.reveal(match),
  parentOf: ({ index }) => ({ index: tree.parentOf(index) }),

  valueAt({ path }) {
    const v = getAtPath(docValue, path);
    return { text: typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? "null") };
  },

  query({ expression }) {
    if (docError) return { ok: false, message: "Fix the document first: it is not valid JSON." };
    const t0 = now();
    try {
      const { matches, truncated } = queryJsonPath(docValue, expression);
      const shown = Math.min(matches.length, MAX_QUERY_VALUES);
      let text = "";
      let cut = false;
      if (shown === 0) text = "[]";
      else {
        const parts: string[] = [];
        let size = 0;
        for (let i = 0; i < shown; i++) {
          const part = (JSON.stringify(matches[i].value, null, 2) ?? "null").replace(/\n/g, "\n  ");
          size += part.length;
          if (size > MAX_QUERY_CHARS && i > 0) {
            cut = true;
            break;
          }
          parts.push(part);
        }
        text = `[\n  ${parts.join(",\n  ")}\n]`;
        if (cut) text += `\n// … output shortened: showing ${parts.length} of ${matches.length} matches`;
      }
      const paths = matches.slice(0, shown).map((m) => toJsonPath(m.path)).join("\n");
      return { ok: true, count: matches.length, truncated, text, paths, shown, ms: Math.round(now() - t0) };
    } catch (err) {
      if (err instanceof JsonPathError) return { ok: false, message: err.message, position: err.position };
      throw err;
    }
  },

  diff({ left, right, options }) {
    const t0 = now();
    const a = parseStrict(left);
    if (!a.ok) return { ok: false, side: "left", error: a.error };
    const b = parseStrict(right);
    if (!b.ok) return { ok: false, side: "right", error: b.error };
    return { ok: true, result: diffJson(a.value, b.value, options), ms: Math.round(now() - t0) };
  },

  convert: ({ text, from, to, options }) => convert(text, from, to, options),
  sample: ({ megabytes }) => ({ text: largeSample(megabytes) }),
};

function utf8Length(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

self.onmessage = (event: MessageEvent<WireRequest>) => {
  const { id, type, payload } = event.data;
  let response: WireResponse;
  try {
    const handler = handlers[type] as (req: unknown) => unknown;
    response = { id, ok: true, result: handler(payload) };
  } catch (err) {
    const message =
      err instanceof RangeError
        ? "This document is too large or too deeply nested for the browser to process."
        : err instanceof Error
          ? err.message
          : "Something went wrong while processing the document.";
    response = { id, ok: false, error: message };
  }
  (self as DedicatedWorkerGlobalScope).postMessage(response);
};

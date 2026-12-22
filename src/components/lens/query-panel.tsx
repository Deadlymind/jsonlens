"use client";

import { useEffect, useState } from "react";
import { Copy, Download, Lightbulb, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { engine } from "@/lib/json/client";
import type { QueryResponse } from "@/lib/json/types";
import { cn } from "@/lib/utils";
import { CodeEditor } from "./code-editor";
import { copyText, downloadText } from "./io";
import { t } from "@/i18n";
import { useLocale } from "@/use-locale";
import { countLabel, diagnostic, numberLabel } from "./messages";

const examples: { expr: string; hint: string }[] = [
  { expr: "$", hint: "The whole document" },
  { expr: "$.*", hint: "Every top-level value" },
  { expr: "$..name", hint: "Every \"name\", at any depth" },
  { expr: "$.items[*].sku", hint: "A property of every array item" },
  { expr: "$.items[0]", hint: "First item" },
  { expr: "$.items[-1:]", hint: "Last item (slice)" },
  { expr: "$.items[?(@.price > 30)]", hint: "Filter by a number" },
  { expr: "$..[?(@.active == true)]", hint: "Filter at any depth" },
  { expr: "$[?(@.email =~ /example\\.com$/)]", hint: "Filter with a regular expression" },
  { expr: "$.items[?(length(@.tags) > 1)].name", hint: "Filter with a function" },
];

interface QueryPanelProps {
  /** Increments every time a new document has been parsed. */
  docVersion: number;
  valid: boolean;
}

export function QueryPanel({ docVersion, valid }: QueryPanelProps) {
  useLocale();
  const [expression, setExpression] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [response, setResponse] = useState<{ docVersion: number; submitted: string; result: QueryResponse } | null>(null);
  const result = response?.docVersion === docVersion && response.submitted === submitted ? response.result : null;
  const [view, setView] = useState<"values" | "paths">("values");

  useEffect(() => {
    if (submitted.trim() === "" || !valid) return;
    let cancelled = false;
    engine()
      .call("query", { expression: submitted })
      .then((res) => {
        if (!cancelled) setResponse({ docVersion, submitted, result: res });
      })
      .catch((err: Error) => {
        if (!cancelled) setResponse({ docVersion, submitted, result: { ok: false, message: err.message } });
      });
    return () => {
      cancelled = true;
    };
  }, [submitted, docVersion, valid]);

  const run = (expr = expression) => {
    setExpression(expr);
    setSubmitted(expr);
    if (expr.trim() === "") setResponse(null);
  };

  const output = result?.ok ? (view === "values" ? result.text : result.paths) : "";
  const shown = result?.ok ? (view === "values" ? result.shown : result.pathsShown) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form
        className="flex items-center gap-1.5 border-b px-2 py-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input
          dir="ltr"
          value={expression}
          onChange={(e) => setExpression(e.target.value)}
          placeholder="JSONPath, for example $.items[?(@.price > 30)].name"
          aria-label="JSONPath expression"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-2.5 font-mono text-[13px] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Example expressions">
              <Lightbulb />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80">
            <DropdownMenuLabel>Examples</DropdownMenuLabel>
            {examples.map((ex) => (
              <DropdownMenuItem key={ex.expr} onSelect={() => run(ex.expr)} className="flex-col items-start gap-0.5">
                <code dir="ltr" className="font-mono text-xs">{ex.expr}</code>
                <span className="text-xs text-muted-foreground">{ex.hint}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button type="submit" className="bg-brand text-brand-foreground hover:bg-brand/90" disabled={!valid}>
          <Play /> Run
        </Button>
      </form>

      {!valid ? (
        <Empty title="Nothing to query yet" text="Queries run against a valid JSON document. Fix or paste one in the editor first." />
      ) : !result || submitted.trim() === "" ? (
        <Empty
          title="Query the document with JSONPath"
          text="Use $ for the root, .name or ['name'] for properties, [0] for indexes, [*] for all children, .. to search at any depth and [?(@.price > 10)] to filter. The lightbulb has examples."
        />
      ) : !result.ok ? (
        <div className="m-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm" role="alert">
          <div className="font-medium text-destructive">The expression could not be evaluated</div>
          <p translate="no" className="mt-1 break-words text-muted-foreground">
            {diagnostic(result.message)}
            {result.position !== undefined ? ` (${t("at character {position}", { position: numberLabel(result.position + 1) })})` : ""}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b px-2 py-1.5 text-xs">
            <span translate="no" className="font-medium" aria-live="polite">
              {countLabel(result.count, "{count} match", "{count} matches", result.truncated)}
            </span>
            <span translate="no" className="text-muted-foreground">
              {t("in {time} ms", { time: numberLabel(result.ms) })}
              {shown < result.count ? " · " + (shown === 1
                ? t("only the first match is shown")
                : t("showing the first {count}", { count: numberLabel(shown) })) : ""}
            </span>
            <div className="ms-auto flex items-center gap-1">
              <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="Result view">
                {(["values", "paths"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={cn(
                      "rounded-md px-2 py-0.5 text-xs font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      view === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Copy result" onClick={() => void copyText(output, "Result copied")}>
                <Copy />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Download result"
                onClick={() => downloadText(output, view === "values" ? "query-result.json" : "query-paths.txt")}
              >
                <Download />
              </Button>
            </div>
          </div>
          <CodeEditor value={output} language={view === "values" ? "json" : "text"} readOnly ariaLabel="Query result" className="flex-1" />
        </>
      )}
    </div>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
      <div className="font-medium">{title}</div>
      <p className="max-w-md text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

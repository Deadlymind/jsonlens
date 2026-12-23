"use client";
import { ArrowDown, ArrowUp, CircleHelp, Search, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { t } from "@/i18n";
import type { Suggestion } from "@/lib/json/suggest";
import { useDocument } from "@/lib/use-document";
import { countLabel, numberLabel, say } from "@/lib/words";
import { stampOf, useAnswer, useDesk } from "./desk";

const SUGGEST: [] = [];

function explain({ asks, name }: Suggestion): string {
  switch (asks) {
    case "whole":
      return t("The whole document");
    case "top":
      return t("Every top-level value");
    case "anywhere":
      return t("Every “{name}”, at any depth", { name });
    case "each":
      return t("“{name}” of every item", { name });
    case "first":
      return t("First item");
    case "last":
      return t("Last item (slice)");
    case "number":
      return t("Filter by a number");
    case "deep":
      return t("Filter at any depth");
    case "pattern":
      return t("Filter with a regular expression");
    case "function":
      return t("Filter with a function");
  }
}

function Suggestions({ onChoose }: { onChoose: (typed: string) => void }) {
  const { doc } = useDesk();
  const list = useAnswer(doc.engine, stampOf(useDocument(doc)), "suggest", SUGGEST);
  return (
    <>
      <p className="menu-title">Example expressions</p>
      {(list ?? []).map((one) => (
        <MenuItem key={one.typed} more={<span data-user-content="">{explain(one)}</span>} onSelect={() => onChoose(one.typed)}>
          <code>{one.typed}</code>
        </MenuItem>
      ))}
    </>
  );
}

/** One field for words and for JSONPath, always in the same place. What is found lights up in every view. */
export function Find() {
  const { doc } = useDesk();
  const { finding, length } = useDocument(doc);
  const field = useRef<HTMLInputElement>(null);
  // What is typed while a large document still looks for the letters before.
  const [draft, setDraft] = useState<string | null>(null);
  const typed = draft ?? finding?.typed ?? "";

  const look = useEffectEvent(async (words: string) => {
    await doc.find(words).catch(() => undefined);
    setDraft((now) => (now === words ? null : now));
    if (doc.snapshot().finding?.result?.count) await doc.step(1, true);
  });
  const wait = length < 300_000 ? 0 : length < 5_000_000 ? 120 : 260;
  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => void look(draft), wait);
    return () => clearTimeout(timer);
  }, [draft, wait]);

  const result = finding && draft === null ? finding.result : null;
  const count = result?.count ?? 0;
  const wrong = result?.error ? say(result.error.said) : null;
  const said = !result
    ? ""
    : wrong
      ? t("Not a JSONPath yet")
      : result.computed
        ? `= ${result.computed.map((one) => numberLabel(one)).join(", ")}`
        : count === 0
          ? t("No matches")
          : finding && finding.at >= 0
            ? t("{at} of {count}", { at: numberLabel(finding.at + 1), count: numberLabel(count) + (result.truncated ? "+" : "") })
            : countLabel(count, "{count} match", "{count} matches", { plus: result.truncated });

  return (
    <search className="find">
      <Search size={18} aria-hidden="true" />
      <input
        ref={field}
        className="data"
        translate="no"
        data-search-field=""
        aria-label={t("Search keys and values, or write a JSONPath")}
        placeholder={t("Search, or $..path")}
        value={typed}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        dir="ltr"
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? "find-reason" : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (draft === null && count) void doc.step(event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape" && typed) {
            event.preventDefault();
            setDraft("");
          }
        }}
      />
      <output aria-live="polite">{said}</output>
      {wrong ? (
        <p className="find-reason" id="find-reason">
          {wrong}
        </p>
      ) : null}
      {typed ? (
        <>
          <button type="button" className="icon-btn" aria-label="Previous match" title="Previous match" disabled={!count} onClick={() => void doc.step(-1)}>
            <ArrowUp size={17} aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" aria-label="Next match" title="Next match" disabled={!count} onClick={() => void doc.step(1)}>
            <ArrowDown size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear search"
            title="Clear search"
            onClick={() => {
              setDraft("");
              field.current?.focus();
            }}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </>
      ) : (
        <Menu label="Example expressions" className="icon-btn" button={<CircleHelp size={18} aria-hidden="true" />} end>
          <Suggestions
            onChoose={(path) => {
              setDraft(path);
              field.current?.focus();
            }}
          />
        </Menu>
      )}
    </search>
  );
}

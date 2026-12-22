"use client";

import { LanguageMenu } from "../../app/language";
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeftRight, CircleHelp, FileDiff, FileJson, Loader2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { LogoMark } from "@/components/site/logo";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import type { SourceFormat } from "@/lib/json/convert";
import { samples } from "@/lib/json/samples";
import type { Indent } from "@/lib/json/transform";
import { cn } from "@/lib/utils";
import { ConvertPanel, type ConvertInput } from "./convert-panel";
import { DiffPanel } from "./diff-panel";
import { InspectPanel } from "./inspect-panel";
import { KEYS, MAX_REMEMBER_CHARS, storage } from "./io";
import { useDocument } from "./use-document";

type Tab = "inspect" | "diff" | "convert";
type FormatIndent = Exclude<Indent, "min">;

const TABS: { id: Tab; label: string; icon: typeof FileJson }[] = [
  { id: "inspect", label: "Inspect", icon: FileJson },
  { id: "diff", label: "Diff", icon: FileDiff },
  { id: "convert", label: "Convert", icon: ArrowLeftRight },
];

function LoadingShell() {
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <LogoMark />
        <span className="text-[15px] font-semibold tracking-tight">
          JSON<span className="text-brand">Lens</span>
        </span>
      </header>
      <main className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading the viewer…
        <noscript>JSONLens needs JavaScript: it runs entirely in your browser.</noscript>
      </main>
    </div>
  );
}

/**
 * The tool reads the URL and localStorage on first render. `useSearchParams` makes
 * it render in the browser only (the shell above is what gets prerendered), and it
 * reports the right query string after a client-side navigation, when
 * `window.location` is still the previous page.
 */
export function Workspace() {
  return (
    <Suspense fallback={<LoadingShell />}>
      <WorkspaceClient />
    </Suspense>
  );
}

function readInitial(params: URLSearchParams) {
  const tabParam = params.get("tab");
  const tab: Tab = tabParam === "diff" || tabParam === "convert" ? tabParam : "inspect";
  const sampleId = params.get("sample");
  const remember = storage.get(KEYS.remember) !== "0";
  const sample = samples.find((s) => s.id === sampleId);
  const text = sample ? sample.text : remember ? (storage.get(KEYS.doc) ?? "") : "";
  const storedIndent = storage.get(KEYS.indent);
  const indent: FormatIndent = storedIndent === "4" || storedIndent === "tab" ? storedIndent : "2";
  return { tab, text, remember, indent, isSample: !!sample, diffSample: sampleId === "diff" };
}

function WorkspaceClient() {
  const searchParams = useSearchParams();
  const [initial] = useState(() => readInitial(new URLSearchParams(searchParams.toString())));
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [visited, setVisited] = useState<Tab[]>([initial.tab]);
  const [remember, setRemember] = useState(initial.remember);
  const [indent, setIndent] = useState<FormatIndent>(initial.indent);
  const [convertInput, setConvertInput] = useState<ConvertInput>({ text: "", from: "json", to: "yaml" });
  const doc = useDocument(initial.text, initial.isSample);
  const { text, setText } = doc;

  const go = useCallback((next: Tab) => {
    setTab(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    const url = new URL(window.location.href);
    url.searchParams.delete("sample");
    if (next === "inspect") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }, []);

  // Remember the last input on this device (debounced, and only when it is small enough).
  useEffect(() => {
    if (!remember) return;
    const timer = setTimeout(() => {
      if (text.length > 0 && text.length <= MAX_REMEMBER_CHARS) storage.set(KEYS.doc, text);
      else storage.remove(KEYS.doc);
    }, 600);
    return () => clearTimeout(timer);
  }, [text, remember]);

  const changeRemember = (on: boolean) => {
    setRemember(on);
    if (on) {
      storage.remove(KEYS.remember);
      toast.success("JSONLens will remember your last input on this device.");
    } else {
      storage.set(KEYS.remember, "0");
      storage.remove(KEYS.doc);
      toast.success("Turned off. The saved copy was removed from this device.");
    }
  };

  const changeIndent = (next: FormatIndent) => {
    setIndent(next);
    storage.set(KEYS.indent, next);
  };

  const openInConvert = useCallback(
    (content: string, from: SourceFormat) => {
      setConvertInput({ text: content, from, to: "json" });
      go("convert");
    },
    [go],
  );

  const sendToInspect = useCallback(
    (content: string) => {
      setText(content, true);
      go("inspect");
    },
    [go, setText],
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex min-h-12 shrink-0 items-center gap-1 border-b px-2 sm:gap-3 sm:px-3">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="JSONLens home"
        >
          <LogoMark />
          <span className="hidden text-[15px] lg:inline">
            JSON<span className="text-brand">Lens</span>
          </span>
        </Link>
        <div className="inline-flex min-w-0 items-center gap-0.5 rounded-lg bg-muted p-[3px]" role="tablist" aria-label="Tools">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => go(t.id)}
              className={cn(
                "flex min-h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:px-3",
                tab === t.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <t.icon className={cn("size-4 shrink-0", tab === t.id && "text-brand")} />
              {/* On a phone only the open tool shows its name; the others keep
                  it for screen readers and show their icon. */}
              <span className={cn("truncate", tab !== t.id && "max-sm:sr-only", "max-[359px]:sr-only")}>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="ms-auto inline-flex items-center gap-0.5">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Settings">
                <Settings2 />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
              <div className="flex items-start gap-3">
                <Switch id="remember" checked={remember} onCheckedChange={changeRemember} className="mt-0.5" />
                <div>
                  <Label htmlFor="remember">Remember my last input</Label>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Keeps the Inspect document in this browser&apos;s local storage so it is here when you return. It never leaves your device, and
                    documents over 1.5 MB are not saved.
                  </p>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <Button asChild variant="ghost" size="icon" aria-label="Help and FAQ" className="max-[379px]:hidden">
            <Link href="/faq/">
              <CircleHelp />
            </Link>
          </Button>
          <LanguageMenu />
          <ThemeToggle />
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        <div id="panel-inspect" role="tabpanel" aria-labelledby="tab-inspect" className={cn("min-h-0 flex-1 flex-col", tab === "inspect" ? "flex" : "hidden")}>
          <InspectPanel doc={doc} indent={indent} onIndent={changeIndent} onOpenInConvert={openInConvert} />
        </div>
        {visited.includes("diff") ? (
          <div id="panel-diff" role="tabpanel" aria-labelledby="tab-diff" className={cn("min-h-0 flex-1 flex-col", tab === "diff" ? "flex" : "hidden")}>
            <DiffPanel withSample={initial.diffSample} />
          </div>
        ) : null}
        {visited.includes("convert") ? (
          <div
            id="panel-convert"
            role="tabpanel"
            aria-labelledby="tab-convert"
            className={cn("min-h-0 flex-1 flex-col", tab === "convert" ? "flex" : "hidden")}
          >
            <ConvertPanel input={convertInput} onInput={setConvertInput} getInspectText={() => text} onSendToInspect={sendToInspect} />
          </div>
        ) : null}
      </main>
    </div>
  );
}

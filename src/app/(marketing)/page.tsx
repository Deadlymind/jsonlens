import Link from "next/link";
import {
  ArrowRight,
  Braces,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Download,
  FileDiff,
  FileJson,
  Gauge,
  ListTree,
  Lock,
  Minimize2,
  Regex,
  Repeat,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { faqs } from "@/lib/faq";
import { siteConfig } from "@/lib/site";

const features = [
  { icon: Braces, title: "Format & minify", text: "Pretty-print with 2 spaces, 4 spaces or tabs, minify to one line, or sort every key alphabetically." },
  { icon: CheckCircle2, title: "Validate precisely", text: "The first error is pinned to its exact line and column with a message that says what is wrong." },
  { icon: Wrench, title: "Repair broken JSON", text: "Fix trailing commas, single quotes, unquoted keys, comments and Python literals in one click." },
  { icon: ListTree, title: "Tree view", text: "Collapsible nodes with type badges and item counts. Expand everything, or just to a depth." },
  { icon: Search, title: "Search keys & values", text: "Find text anywhere in the document and step through every match, however deep it sits." },
  { icon: Regex, title: "JSONPath queries", text: "Run expressions with wildcards, slices, recursive descent and filters, and export the matches." },
  { icon: FileDiff, title: "Structural diff", text: "Compare two documents side by side. Key order and whitespace never count as a change." },
  { icon: Repeat, title: "Convert both ways", text: "JSON to and from YAML and CSV with nested keys flattened, plus JSON to TypeScript interfaces." },
  { icon: Gauge, title: "Built for large files", text: "Parsing runs in a Web Worker and the tree is virtualised, so files of tens of MB stay usable." },
  { icon: Minimize2, title: "Escape & unescape", text: "Turn any text into a JSON string literal, or unwrap JSON that was stringified twice." },
  { icon: Download, title: "Copy or download", text: "Every output, from formatted JSON to query results and generated types, can be copied or saved." },
  { icon: Lock, title: "Private by design", text: "No uploads and no account. Your last input is kept on your device only, and you can switch that off." },
];

const steps = [
  { icon: ClipboardPaste, title: "Paste or drop", text: "Paste JSON, type it, or drop a file. It is checked as you go." },
  { icon: ListTree, title: "Explore", text: "Browse the tree, search, run a JSONPath query or compare with another version." },
  { icon: Download, title: "Take it with you", text: "Copy or download formatted JSON, YAML, CSV or TypeScript types." },
];

type Tok = [cls: string, text: string];
const K = "text-syn-key";
const S = "text-syn-string";
const N = "text-syn-number";
const B = "text-syn-bool";
const P = "text-muted-foreground";

const codeLines: Tok[][] = [
  [[P, "{"]],
  [[K, '  "id"'], [P, ": "], [S, '"ord_8f3a21"'], [P, ","]],
  [[K, '  "status"'], [P, ": "], [S, '"shipped"'], [P, ","]],
  [[K, '  "customer"'], [P, ": {"]],
  [[K, '    "name"'], [P, ": "], [S, '"Ada Okafor"'], [P, ","]],
  [[K, '    "vip"'], [P, ": "], [B, "true"]],
  [[P, "  },"]],
  [[K, '  "items"'], [P, ": ["]],
  [[P, "    { "], [K, '"sku"'], [P, ": "], [S, '"KB-75-ALU"'], [P, ", "], [K, '"qty"'], [P, ": "], [N, "1"], [P, " },"]],
  [[P, "    { "], [K, '"sku"'], [P, ": "], [S, '"SW-LIN-90"'], [P, ", "], [K, '"qty"'], [P, ": "], [N, "2"], [P, " }"]],
  [[P, "  ],"]],
  [[K, '  "total"'], [P, ": "], [N, "293.96"]],
  [[P, "}"]],
];

const treeRows: { d: number; open?: boolean; k: string; badge: string; tone: string; v?: string; vc?: string; hit?: boolean }[] = [
  { d: 0, open: true, k: "root", badge: "obj", tone: "bg-type-object", v: "5 keys", vc: P },
  { d: 1, k: "id", badge: "str", tone: "bg-type-string", v: '"ord_8f3a21"', vc: S },
  { d: 1, k: "status", badge: "str", tone: "bg-type-string", v: '"shipped"', vc: S, hit: true },
  { d: 1, open: true, k: "customer", badge: "obj", tone: "bg-type-object", v: "2 keys", vc: P },
  { d: 2, k: "name", badge: "str", tone: "bg-type-string", v: '"Ada Okafor"', vc: S },
  { d: 2, k: "vip", badge: "bool", tone: "bg-type-boolean", v: "true", vc: B },
  { d: 1, open: false, k: "items", badge: "arr", tone: "bg-type-array", v: "2 items", vc: P },
  { d: 1, k: "total", badge: "num", tone: "bg-type-number", v: "293.96", vc: N },
];

function HeroPreview() {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-xl shadow-brand/5">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="ml-2 font-mono text-xs text-muted-foreground">order.json</span>
        <span className="ml-auto flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="size-3" /> Valid JSON
        </span>
      </div>
      <div dir="ltr" className="grid font-mono text-[12.5px] leading-[1.7] md:grid-cols-2">
        <div translate="no" className="overflow-hidden border-b p-4 md:border-r md:border-b-0" aria-hidden="true">
          {codeLines.map((line, i) => (
            <div key={i} className="flex whitespace-pre">
              <span className="mr-4 w-5 shrink-0 text-right text-muted-foreground/50 select-none">{i + 1}</span>
              <span className="overflow-hidden text-ellipsis whitespace-pre">
                {line.map(([cls, text], j) => (
                  <span key={j} className={cls}>
                    {text}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
        <div className="p-3" aria-hidden="true">
          <div className="mb-2 flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-xs text-muted-foreground">
            <Search className="size-3.5" /> <span translate="no" className="text-foreground">shipped</span>
            <span className="ml-auto tabular">1 / 1</span>
          </div>
          {treeRows.map((r, i) => (
            <div
              key={i}
              className={`flex items-center gap-1.5 rounded-md px-1.5 py-[3px] ${r.hit ? "bg-brand-soft" : ""}`}
              style={{ paddingLeft: 6 + r.d * 16 }}
            >
              {r.open === undefined ? (
                <span className="size-3.5" />
              ) : r.open ? (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-3.5 text-muted-foreground" />
              )}
              <span translate={r.d ? "no" : undefined} className={r.d === 0 ? "text-muted-foreground" : K}>{r.k}</span>
              <span className={`rounded px-1 text-[10px] leading-4 font-medium text-white ${r.tone}`}>{r.badge}</span>
              <span translate={r.open === undefined ? "no" : undefined} className={`truncate ${r.vc}`}>{r.v}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: siteConfig.name,
    url: siteConfig.url,
    description: siteConfig.description,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Hero */}
      <section className="relative overflow-hidden border-b">
        <div className="bg-dots absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        <div className="mx-auto max-w-6xl px-4 pt-16 pb-16 sm:px-6 sm:pt-24">
          <div className="mx-auto max-w-3xl text-center">
            <p className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 font-mono text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-brand" /> free · no sign-up · runs in your browser
            </p>
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
              See what is really inside your <span className="text-brand">JSON</span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-pretty text-muted-foreground">
              A fast viewer, formatter, validator, diff and converter in one tab. Paste an API response or drop a 50 MB
              export: it is parsed on your device and never uploaded.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg" className="h-11 bg-brand px-5 text-base text-brand-foreground hover:bg-brand/90">
                <Link href="/viewer/">
                  Open the viewer <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-11 px-5 text-base">
                <Link href="/viewer/?sample=order">Try a sample</Link>
              </Button>
            </div>
          </div>
          <div className="mx-auto mt-14 max-w-4xl">
            <HeroPreview />
          </div>
        </div>
      </section>

      {/* Tools strip */}
      <section className="border-b bg-muted/30">
        <div className="mx-auto grid max-w-6xl gap-px px-4 py-10 sm:grid-cols-3 sm:px-6">
          {[
            { icon: FileJson, href: "/viewer/", t: "Inspect", d: "Format, validate, repair, browse the tree and query with JSONPath." },
            { icon: FileDiff, href: "/viewer/?tab=diff", t: "Diff", d: "Compare two documents structurally, ignoring key order." },
            { icon: Repeat, href: "/viewer/?tab=convert", t: "Convert", d: "JSON ⇄ YAML, JSON ⇄ CSV and JSON → TypeScript." },
          ].map((x) => (
            <Link key={x.t} href={x.href} className="group rounded-xl p-5 transition-colors hover:bg-background">
              <x.icon className="size-5 text-brand" />
              <div className="mt-3 flex items-center gap-1 font-medium">
                {x.t} <ArrowRight className="size-4 opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{x.d}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-16">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <p className="font-mono text-sm font-medium text-brand">features</p>
          <h2 className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-balance">
            Everything you reach for when a payload does not look right
          </h2>
          <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="flex gap-4">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
                  <f.icon className="size-[18px]" />
                </div>
                <div>
                  <h3 className="font-medium">{f.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Repair example */}
      <section className="border-t bg-muted/30">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div>
            <p className="font-mono text-sm font-medium text-brand">validate &amp; repair</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">It tells you where, and why</h2>
            <p className="mt-4 text-muted-foreground">
              No more &ldquo;Unexpected token&rdquo; guessing games. JSONLens points at the exact line and column and explains the
              problem in plain words. If it is one of the usual suspects, one click repairs it.
            </p>
            <ul className="mt-6 space-y-2 text-sm">
              {["Trailing and missing commas", "Single quotes and unquoted keys", "Comments left in config files", "True, False, None, undefined and NaN"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Sparkles className="size-4 text-brand" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card font-mono text-[12.5px] leading-[1.7] shadow-sm" aria-hidden="true">
            <div dir="ltr" translate="no" className="p-4 whitespace-pre">
              <div><span className="mr-4 text-muted-foreground/50">1</span><span className={P}>{"{"}</span></div>
              <div><span className="mr-4 text-muted-foreground/50">2</span>{"  "}<span className={K}>&quot;name&quot;</span><span className={P}>: </span><span className={S}>&quot;checkout&quot;</span><span className={P}>,</span></div>
              <div className="-mx-4 bg-destructive/10 px-4">
                <span className="mr-4 text-muted-foreground/50">3</span>{"  "}<span className={K}>&quot;features&quot;</span><span className={P}>: [</span><span className={S}>&quot;retries&quot;</span><span className="rounded-sm bg-destructive/25 text-destructive underline decoration-wavy">,</span><span className={P}>]</span>
              </div>
              <div><span className="mr-4 text-muted-foreground/50">4</span><span className={P}>{"}"}</span></div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t bg-destructive/5 px-4 py-3 font-sans text-[13px]">
              <span className="font-medium text-destructive">Line 3, column 25</span>
              <span className="text-muted-foreground">Trailing comma: remove the comma before &quot;]&quot;</span>
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-brand-foreground">
                <Wrench className="size-3.5" /> Try to repair
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <p className="font-mono text-sm font-medium text-brand">how it works</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">Three steps, no setup</h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="rounded-2xl border p-6">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm text-brand">0{i + 1}</span>
                  <s.icon className="size-5 text-muted-foreground" />
                </div>
                <h3 className="mt-4 font-medium">{s.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Privacy */}
      <section className="border-t bg-muted/30">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <p className="font-mono text-sm font-medium text-brand">privacy</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">Safe for production payloads</h2>
            <p className="mt-4 text-muted-foreground">
              API responses carry tokens, emails and customer records. JSONLens is a static site with no backend, so there is
              nowhere for that data to go.
            </p>
            <Button asChild variant="outline" className="mt-6">
              <Link href="/privacy/">
                Read the privacy policy <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { icon: Lock, t: "Never uploaded", d: "Parsing, diffing and converting all happen in your tab." },
              { icon: Zap, t: "Off the main thread", d: "A Web Worker does the heavy lifting, so the page never freezes." },
              { icon: ShieldCheck, t: "No account", d: "Nothing to sign up for, nothing to leak." },
              { icon: Gauge, t: "Works offline", d: "Once loaded, it keeps working without a connection." },
            ].map((x) => (
              <div key={x.t} className="rounded-xl border bg-background p-5">
                <x.icon className="mb-3 size-5 text-brand" />
                <div className="font-medium">{x.t}</div>
                <div className="mt-1 text-sm text-muted-foreground">{x.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ teaser */}
      <section className="border-t">
        <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <h2 className="text-center text-3xl font-semibold tracking-tight">Common questions</h2>
          <dl className="mt-10 space-y-4">
            {faqs.slice(0, 4).map((f) => (
              <div key={f.q} className="rounded-xl border bg-background p-5">
                <dt className="font-medium">{f.q}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.a}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-8 text-center">
            <Button asChild variant="outline">
              <Link href="/faq/">
                See all questions <ArrowRight />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="border-t bg-muted/30">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-5 px-4 py-20 text-center sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight text-balance">Got a payload to look at?</h2>
          <p className="max-w-lg text-muted-foreground">Paste it in, or explore with a sample document. It takes seconds and costs nothing.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" className="h-11 bg-brand px-5 text-base text-brand-foreground hover:bg-brand/90">
              <Link href="/viewer/">
                Open the viewer <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-11 px-5 text-base">
              <Link href="/viewer/?tab=diff&sample=diff">Compare two documents</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}

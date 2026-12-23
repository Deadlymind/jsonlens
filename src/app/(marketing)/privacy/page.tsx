import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { DesignNote } from "@/design/DesignSwitch";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "JSONLens processes your JSON entirely in your browser. No uploads, no accounts, no database and no tracking of your data.",
  alternates: { canonical: "/privacy/" },
};

const sections: { title: string; body: string[] }[] = [
  {
    title: "The short version",
    body: [
      "JSONLens never receives your documents. Everything you paste, type or open is parsed, formatted, compared and converted by code running inside your own browser tab. We have no servers that process data, no database and no user accounts.",
    ],
  },
  {
    title: "What happens to your documents",
    body: [
      "When you paste text or choose a file, your browser reads it from your device using the standard Clipboard and File APIs. The contents are handed to a Web Worker, a background thread inside the same tab, which does the heavy work. Nothing is transmitted over the network.",
      "Downloads are generated locally and saved through your browser's normal download mechanism. Files you open are never modified.",
    ],
  },
  {
    title: "Data we collect",
    body: [
      "JSONLens does not collect, store or transmit the contents of your documents, the names of your files, your queries, or any personal information.",
      "The site is delivered as static files. Like any website, the hosting provider that serves those files may keep standard technical access logs (such as IP address, browser type and time of request) for security and reliability. These logs never contain your JSON.",
    ],
  },
  {
    title: "Cookies and local storage",
    body: [
      "JSONLens uses no tracking or advertising cookies. Your browser stores your language, theme and indentation preferences on this device. It also saves the last document you opened in the viewer unless you turn this off.",
      "Documents larger than about 1.5 MB are never saved. The Clear button removes the saved document, and the settings menu in the viewer has a switch that stops JSONLens from remembering your input at all. You can also clear everything from your browser settings.",
    ],
  },
  {
    title: "Third parties",
    body: [
      "No third-party analytics, advertising or tracking scripts are loaded by the application. The editor, YAML and CSV support use open-source libraries (CodeMirror, yaml and PapaParse) that are bundled with the site and run locally.",
    ],
  },
  {
    title: "Working offline",
    body: [
      "Once the viewer has loaded you can disconnect from the internet and keep working. This is a simple way to verify that no data is sent anywhere.",
    ],
  },
  {
    title: "Changes to this policy",
    body: ["If this policy changes, the updated version will be published on this page with a new revision date."],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-24">
      <p className="font-mono text-sm font-medium text-brand">privacy</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">Privacy policy</h1>
      <p className="mt-3 text-sm text-muted-foreground">Last updated: December 22, 2026</p>
      <div className="mt-8 flex items-start gap-3 rounded-2xl border border-brand/30 bg-brand-soft/60 p-5">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand" />
        <p className="text-[15px]">
          <strong>Your JSON stays on your device.</strong> Your browser processes the document locally. If you save your last input, the copy stays in this browser.
        </p>
      </div>
      <div className="mt-10 space-y-10">
        {sections.map((s) => (
          <section key={s.title}>
            <h2 className="text-xl font-semibold tracking-tight">{s.title}</h2>
            <div className="mt-3 space-y-3 leading-relaxed text-muted-foreground">
              {s.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {s.title === "Cookies and local storage" ? <DesignNote /> : null}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { ClearSavedWork } from "@/components/site/clear-saved-work";
import { DesignNote } from "@/design/DesignSwitch";
import "@/styles/words.css";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "JSONLens processes your JSON entirely in your browser. No uploads, no accounts, no database and no tracking of your data.",
  alternates: { canonical: "/privacy/" },
};

const sections = [
  {
    title: "The short version",
    body: [
      "JSONLens never receives your documents. Everything you paste, type or open is parsed, formatted, compared and converted by code running inside your own browser tab. We have no servers that process data, no database and no user accounts.",
    ],
  },
  {
    title: "What happens to your documents",
    body: [
      "When you paste text or choose a file, your browser reads it from your device. A large document is handed to a background thread of the same tab, which does the heavy work. Nothing is sent over the network.",
      "Downloads are made on your device and saved the way your browser always saves files. Files you open are never modified. \"Send to\" hands a file from this tab to another Loadout app in a new tab, inside your browser.",
    ],
  },
  {
    title: "What stays in this browser",
    body: [
      "So that nothing is lost when you close the tab, this browser keeps the document you are working on and the one before it, each up to 30 MB, and what you put into Compare, Convert and Schema. If you work in two tabs, it keeps both versions.",
      "\"Remember my work\" in the viewer switches this off and deletes what was kept. Your language, your theme and a few preferences of the viewer are kept as well.",
      "The classic design keeps its last document by itself, up to about 1.5 MB, and has a switch of its own for that. The new design reads that document and never changes it. \"Clear saved work\" deletes what both designs keep.",
    ],
    clear: true,
  },
  {
    title: "Data we collect",
    body: [
      "JSONLens does not collect, store or transmit the contents of your documents, the names of your files, your queries, or any personal information. It uses no cookies for tracking or advertising.",
      "The site is delivered as static files. Like any website, the hosting provider that serves those files may keep standard technical access logs (such as IP address, browser type and time of request) for security and reliability. These logs never contain your JSON.",
    ],
    cookie: true,
  },
  {
    title: "Third parties",
    body: [
      "No third-party analytics, advertising or tracking scripts are loaded by the application. The editor and the YAML support use open-source libraries (CodeMirror and yaml) that are bundled with the site and run locally.",
    ],
  },
  {
    title: "Working offline",
    body: ["Once the viewer has loaded you can disconnect from the internet and keep working. This is a simple way to verify that no data is sent anywhere."],
  },
  {
    title: "Changes to this policy",
    body: ["If this policy changes, the updated version will be published on this page with a new revision date."],
  },
];

export default function PrivacyPage() {
  return (
    <main id="content" className="words">
      <h1>Privacy policy</h1>
      <p>Last updated: 23 December 2026</p>
      <div className="word-rows">
        {sections.map(({ title, body, clear, cookie }) => (
          <section key={title}>
            <h2>{title}</h2>
            <div>
              {body.map((text) => (
                <p key={text}>{text}</p>
              ))}
              {cookie ? <DesignNote /> : null}
              {clear ? <ClearSavedWork /> : null}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}

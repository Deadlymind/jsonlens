import type { Metadata } from "next";
import Link from "next/link";
import { LensFace } from "@/components/home/lens";
import { Footer } from "@/components/site/footer";
import { Header } from "@/components/site/header";
import { excerpt } from "@/lib/json/write";
import { NULL, scan } from "@/lib/json/scan";
import { site } from "@/lib/site";
import "@/styles/lens.css";
import "@/styles/words.css";

export const metadata: Metadata = {
  title: { absolute: `Page not found | ${site.name}` },
  robots: { index: false },
};

const nothing = { ...excerpt(scan("null"), 0), node: 0, from: 0, to: 0, path: ["this", "page"], kind: NULL, bytes: 4, count: 0, share: 0, picture: null };

/** An empty stretch of the map, and a lens with nothing under it. */
export default function NotFound() {
  return (
    <>
      <Header />
      <main id="content" className="words lost">
        <div>
          <h1>This page could not be found</h1>
          <p>The link may be broken, or the page may have moved.</p>
          <div className="lost-buttons">
            <Link className="btn main" href="/viewer/">
              Open the viewer
            </Link>
            <Link className="btn" href="/">
              Home
            </Link>
          </div>
        </div>
        <div className="lost-lens" aria-hidden="true">
          <LensFace seen={{ kind: "value", peek: nothing }} />
        </div>
      </main>
      <Footer />
    </>
  );
}

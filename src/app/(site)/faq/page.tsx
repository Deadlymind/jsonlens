import type { Metadata } from "next";
import Link from "next/link";
import { FaqMap } from "@/components/site/faq-map";
import { faqs } from "@/lib/faq";
import "@/styles/words.css";

export const metadata: Metadata = {
  title: "Questions and answers",
  description: "Answers about JSONLens: privacy, large files, the map, mending broken JSON, JSONPath, comparing, JSON Schema, CSV and TypeScript.",
  alternates: { canonical: "/faq/" },
};

const entries = faqs.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }));
const jsonLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: entries };

export default function FaqPage() {
  return (
    <main id="content" className="words">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replaceAll("<", "\\u003c") }} />
      <h1>Questions and answers</h1>
      <FaqMap entries={entries} />
      <div className="word-rows">
        {faqs.map(({ id, q, a }) => (
          <section key={id} id={id}>
            <h2>{q}</h2>
            <p>{a}</p>
          </section>
        ))}
      </div>
      <p className="words-end">
        <Link className="btn main" href="/viewer/">
          Open the viewer
        </Link>
      </p>
    </main>
  );
}

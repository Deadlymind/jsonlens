"use client";
import Link from "next/link";
import { handOver } from "@/lib/handover";

/** Takes the data that this page holds for search engines over into the viewer. */
export function OpenPageData() {
  const take = () => {
    const data: unknown = JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? "null");
    handOver({ text: JSON.stringify(data, null, 2), name: "faq.json", hint: "json", path: ["mainEntity"] });
  };
  return (
    <Link href="/viewer/?from=map" prefetch={false} onClick={take}>
      Open it in the viewer
    </Link>
  );
}

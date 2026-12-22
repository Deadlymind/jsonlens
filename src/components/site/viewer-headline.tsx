"use client";

import { t } from "@/i18n";
import { useLocale } from "@/use-locale";

// Translate the complete sentence first. The highlighted term can be anywhere.
export function ViewerHeadline() {
  useLocale();
  const heading = t("See what is really inside your JSON");
  return (
    <h1 translate="no" className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
      {heading.split(/(JSON)/).map((part, i) =>
        part === "JSON" ? <bdi dir="ltr" key={i} className="text-brand">{part}</bdi> : part,
      )}
    </h1>
  );
}

import { useMemo } from "react";
import { t } from "@/i18n";
import { useLocale } from "@/use-locale";
import { csvSample, yamlSample } from "@/lib/json/samples";

// Only pristine built-in examples carry a seed. Edits and file loads always
// supply plain strings, even if their contents happen to match a sample.
export type DocumentInput = string | { seed: string };

const names = new Set([
  "75% aluminium keyboard", "Linear switches (90 pack)", "Coiled USB-C cable", "PBT keycap set",
  "Platform", "Docs", "Design", "Support", "Lighthouse", "Ferry route", "Old town",
]);
const logTitle = "JSONLens sample event log";

export function sampleText(seed: string, lang: string) {
  if (lang === "en") return seed;
  // Only the title in a large event log is prose. Avoid scanning every record.
  if (seed.startsWith('{\n  "generated": "JSONLens sample event log"')) {
    return seed.replace(JSON.stringify(logTitle), () => JSON.stringify(t(logTitle)));
  }
  if (seed === yamlSample) return seed.replace("Deployment settings", () => t("Deployment settings"));
  if (seed === csvSample) {
    return seed.replace(/,(Platform|Docs|Design),/g, (_, team: string) => {
      const label = t(team);
      return /[",\r\n]/.test(label) ? `,"${label.replaceAll('"', '""')}",` : `,${label},`;
    });
  }
  if (seed.includes("// settings exported from the dashboard")) {
    return seed.replace("settings exported from the dashboard", () => t("settings exported from the dashboard"));
  }
  return seed.replace(/"([^"\\]*)"/g, (quoted, name: string) => names.has(name) ? JSON.stringify(t(name)) : quoted);
}

export function useSampleText(input: DocumentInput) {
  const lang = useLocale();
  return useMemo(() => typeof input === "string" ? input : sampleText(input.seed, lang), [input, lang]);
}

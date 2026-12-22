import { toast } from "sonner";
import { createElement } from "react";
import { t } from "@/i18n";
import { useLocale } from "@/use-locale";

// Keep notifications in sync while visible. File names and diagnostic
// fragments are inserted as text after lookup, never scanned for UI labels.
type NoticeText = (lang: string) => string;
function Notice({ resolve }: { resolve: NoticeText }) {
  const lang = useLocale();
  return createElement("span", { translate: "no", dir: "auto" }, resolve(lang));
}

export function notice(resolve: NoticeText) {
  return createElement(Notice, { resolve });
}

export async function copyText(text: string, what = "Copied"): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(notice(() => t(`${what} to clipboard`)));
    return true;
  } catch {
    // Clipboard access can be blocked (permissions, insecure origin): fall back to a hidden textarea.
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (ok) {
        toast.success(notice(() => t(`${what} to clipboard`)));
        return true;
      }
    } catch {
      // fall through
    }
    toast.error("Could not copy. Your browser blocked clipboard access.");
    return false;
  }
}

const MIME: Record<string, string> = {
  json: "application/json",
  geojson: "application/geo+json",
  ndjson: "application/x-ndjson",
  yaml: "application/yaml",
  yml: "application/yaml",
  csv: "text/csv",
  ts: "text/plain",
  txt: "text/plain",
};

export function downloadText(text: string, filename: string) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "txt";
  const blob = new Blob([text], { type: `${MIME[ext] ?? "text/plain"};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast.success(notice(() => t("Saved {name}", { name: filename })));
}

export const MAX_FILE_BYTES = 200 * 1024 * 1024;

export async function readFileText(file: File): Promise<string | null> {
  const { name } = file;
  if (file.size > MAX_FILE_BYTES) {
    toast.error(notice(() => t("{name} is larger than 200 MB, which is more than a browser tab can handle.", { name })));
    return null;
  }
  try {
    const text = await file.text();
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch {
    toast.error(notice(() => t("Could not read {name}.", { name })));
    return null;
  }
}

/** Open the system file picker and resolve with the chosen file (or null). */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

const store = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage full or disabled: remembering input is best-effort.
    }
  },
  remove(key: string) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  },
};

export const storage = store;
export const KEYS = { doc: "jsonlens:doc", remember: "jsonlens:remember", indent: "jsonlens:indent" } as const;
/** Larger documents are not written to localStorage (it is limited to a few MB per site). */
export const MAX_REMEMBER_CHARS = 1_500_000;

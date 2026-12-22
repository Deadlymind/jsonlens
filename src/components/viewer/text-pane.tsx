"use client";
import { ALargeSmall, ArrowDownAZ, Copy, Ellipsis, List, ListX, Minimize, Quote, ReplaceAll, WrapText } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { TextHandle } from "@/components/editor/document-editor";
import { CodeLines } from "@/components/ui/code-lines";
import { Menu, MenuItem } from "@/components/ui/menu";
import { t } from "@/i18n";
import { copy } from "@/kit";
import { setPreferences, type Preferences } from "@/lib/preferences";
import { useDocument, usePreferences } from "@/lib/use-document";
import { useLocale } from "@/use-locale";
import { escapeText, layOut, relist } from "./actions";
import { stampOf, useAnswer, useDesk } from "./desk";
import { Pane, type PaneName } from "./pane";

const INDENTS: readonly [Preferences["indent"], string][] = [
  ["2", "2 spaces"],
  ["4", "4 spaces"],
  ["tab", "Tabs"],
  ["fit", "Short lists on one line"],
];
export const UNITS: Record<Preferences["indent"], string> = { "2": "  ", "4": "    ", tab: "\t", fit: "  " };

/** The lines around the selected value, until the editor is there. The page is drawn with them already. */
function Still() {
  const { doc } = useDesk();
  const state = useDocument(doc);
  const offset = state.selection?.start ?? 0;
  const input = useMemo((): [{ offset: number; before: number; after: number; clip: number }] => [{ offset, before: 16, after: 30, clip: 160 }], [offset]);
  const around = useAnswer(doc.engine, stampOf(state), "around", input);
  if (!around) return <div className="code-host" />;
  return (
    <pre className="still" data-user-content="">
      {around.lines.map((line, k) => (
        <div key={k} className={k === around.at ? "chosen" : undefined}>
          <i>{around.first + k}</i>
          <CodeLines lines={[line]} />
        </div>
      ))}
    </pre>
  );
}

const DocumentEditor = dynamic(() => import("@/components/editor/document-editor"), { ssr: false, loading: Still });

function Layout({ onSearch }: { onSearch: () => void }) {
  const { doc } = useDesk();
  const { summary } = useDocument(doc);
  const { indent, wrap } = usePreferences();
  return (
    <Menu label="Layout of the text" className="icon-btn" button={<Ellipsis size={20} aria-hidden="true" />} end>
      <p className="menu-title">Format with</p>
      {INDENTS.map(([id, label]) => (
        <MenuItem
          key={id}
          chosen={indent === id}
          onSelect={() => {
            setPreferences({ indent: id });
            void layOut(doc, id);
          }}
        >
          {label}
        </MenuItem>
      ))}
      <hr />
      <MenuItem icon={<Minimize size={18} aria-hidden="true" />} onSelect={() => void layOut(doc, "min")}>
        Minify
      </MenuItem>
      <MenuItem icon={<ArrowDownAZ size={18} aria-hidden="true" />} onSelect={() => void layOut(doc, indent, true)}>
        Sort keys
      </MenuItem>
      {summary?.lines ? (
        <MenuItem icon={<ListX size={18} aria-hidden="true" />} onSelect={() => void relist(doc, "list")}>
          Put the lines into one list
        </MenuItem>
      ) : (
        <MenuItem icon={<List size={18} aria-hidden="true" />} onSelect={() => void relist(doc, "lines")}>
          One item on each line
        </MenuItem>
      )}
      <MenuItem icon={<Quote size={18} aria-hidden="true" />} onSelect={() => void escapeText(doc, "escape")}>
        Escape as a JSON string
      </MenuItem>
      <MenuItem icon={<ALargeSmall size={18} aria-hidden="true" />} onSelect={() => void escapeText(doc, "unescape")}>
        Unescape a JSON string
      </MenuItem>
      <hr />
      <MenuItem icon={<ReplaceAll size={18} aria-hidden="true" />} onSelect={onSearch}>
        Find and replace
      </MenuItem>
      <MenuItem icon={<WrapText size={18} aria-hidden="true" />} chosen={wrap} stays onSelect={() => setPreferences({ wrap: !wrap })}>
        Wrap long lines
      </MenuItem>
    </Menu>
  );
}

/** The document as text. `jump` is a place that somebody asked for from elsewhere. */
export function TextPane({ jump, onJumped, only, onOnly }: { jump: { offset: number } | null; onJumped: () => void; only: PaneName | null; onOnly: (name: PaneName | null) => void }) {
  const { doc } = useDesk();
  const lang = useLocale();
  const { indent, wrap } = usePreferences();
  // The editor arrives a moment after the page. Until then nobody can be sent to a place in it.
  const [editor, setEditor] = useState<TextHandle | null>(null);
  const manner = useMemo(
    () => ({ lang, label: t("JSON text"), notation: "json" as const, wrap, unit: UNITS[indent], hint: t("Paste JSON here, type it, or drop a file anywhere on this page.") }),
    [lang, wrap, indent],
  );
  const follow = useEffectEvent((offset: number) => {
    editor?.focusAt(offset);
    onJumped();
  });
  useEffect(() => {
    if (jump && editor) follow(jump.offset);
  }, [jump, editor]);

  return (
    <Pane
      name="text"
      title="Text"
      only={only}
      onOnly={onOnly}
      tools={
        <>
          <button type="button" className="btn small" onClick={() => void layOut(doc, indent)}>
            Format
          </button>
          <button type="button" className="icon-btn" aria-label="Copy the document" title="Copy the document" onClick={() => void copy(doc.text, t("Document copied"))}>
            <Copy size={17} aria-hidden="true" />
          </button>
          <Layout onSearch={() => editor?.showSearch()} />
        </>
      }
    >
      <DocumentEditor doc={doc} manner={manner} ref={setEditor} />
    </Pane>
  );
}

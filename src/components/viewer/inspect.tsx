"use client";
import { FileText, ListTree, Map as MapIcon, Search } from "lucide-react";
import type { CSSProperties } from "react";
import { Splitter } from "@/components/ui/splitter";
import { setPreferences } from "@/lib/preferences";
import { usePreferences } from "@/lib/use-document";
import { MapPane } from "./map-pane";
import type { PaneName } from "./pane";
import { TextPane } from "./text-pane";
import { TreePane } from "./tree-pane";
import { Views } from "./views";

export type View = "map" | "tree" | "text";

const VIEWS = [
  { id: "map", name: "Map", Icon: MapIcon },
  { id: "tree", name: "Tree", Icon: ListTree },
  { id: "text", name: "Text", Icon: FileText },
] as const;

interface InspectProps {
  /** The view that a phone shows. */
  view: View;
  onView: (view: View) => void;
  /** The view that has all the room, or null for all of them side by side. */
  only: PaneName | null;
  onOnly: (name: PaneName | null) => void;
  /** A place in the text that somebody asked for from elsewhere. */
  jump: { offset: number } | null;
  onJumped: () => void;
}

/** Text, tree and map of the same document. What is chosen in one is chosen in all of them. */
export function Inspect({ view, onView, only, onOnly, jump, onJumped }: InspectProps) {
  const {
    cuts: [first, second],
  } = usePreferences();
  return (
    <div className="panes inspect" data-part={view} data-only={only ?? undefined} style={{ "--first": first, "--second": second } as CSSProperties}>
      <TextPane jump={jump} onJumped={onJumped} only={only} onOnly={onOnly} />
      <Splitter label="Width of the text" value={first} least={0.16} most={second - 0.16} usual={0.3} onMove={(next) => setPreferences({ cuts: [next, second] })} />
      <TreePane only={only} onOnly={onOnly} />
      <Splitter label="Width of the tree" value={second} least={first + 0.16} most={0.84} usual={0.57} onMove={(next) => setPreferences({ cuts: [first, next] })} />
      <MapPane only={only} onOnly={onOnly} />
      <Views list={VIEWS} shown={view} onShow={onView}>
        <button type="button" onClick={() => document.querySelector<HTMLElement>("[data-search-field]")?.focus()}>
          <Search size={20} aria-hidden="true" />
          <span>Search</span>
        </button>
      </Views>
    </div>
  );
}

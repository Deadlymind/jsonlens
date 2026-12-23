"use client";
import { ClipboardPaste, Eraser, FileInput, FolderOpen, History } from "lucide-react";
import { useMemo } from "react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { LARGE, samples } from "@/lib/samples";
import { usePreferences } from "@/lib/use-document";
import { sizeLabel } from "@/lib/words";
import { useDesk } from "./desk";
import type { Drafts } from "./use-drafts";
import type { Opening } from "./use-opening";

/** Where documents come from. In every tool the same menu at the same place, with what makes sense there. */
export function OpenMenu({ opening, drafts }: { opening: Opening; drafts: Drafts }) {
  const { tool, doc } = useDesk();
  const { remember } = usePreferences();
  const { earlier } = drafts;
  // Letters are not bytes, and everywhere else a size is given in bytes.
  const size = useMemo(() => (earlier ? sizeLabel(new Blob([earlier.text]).size) : ""), [earlier]);
  const pair = tool === "compare";
  const own = !pair && tool !== "convert";
  return (
    <Menu
      label="Open"
      worded
      className="btn small roomy"
      end
      button={
        <>
          <FolderOpen size={17} aria-hidden="true" />
          <span>Open</span>
        </>
      }
    >
      <MenuItem icon={<FolderOpen size={18} aria-hidden="true" />} keys="mod+o" onSelect={() => opening.pick()}>
        {pair ? "Open one or two files" : "Open a file"}
      </MenuItem>
      <MenuItem icon={<ClipboardPaste size={18} aria-hidden="true" />} onSelect={opening.paste}>
        Paste a text
      </MenuItem>
      {own ? null : (
        <MenuItem icon={<FileInput size={18} aria-hidden="true" />} more={<span data-user-content="">{doc.meta.name}</span>} disabled={!doc.text.trim()} onSelect={() => opening.bring()}>
          {pair ? "Use the open document as the original" : "Use the open document"}
        </MenuItem>
      )}
      {own && earlier ? (
        <MenuItem icon={<History size={18} aria-hidden="true" />} more={<span data-user-content="">{`${earlier.name}, ${size}`}</span>} onSelect={() => opening.open(earlier)}>
          The document before this one
        </MenuItem>
      ) : null}
      <MenuItem icon={<Eraser size={18} aria-hidden="true" />} onSelect={opening.clear}>
        Clear
      </MenuItem>
      <hr />
      <p className="menu-title">Samples</p>
      {own ? (
        <>
          {samples.map(({ id, label, description }) => (
            <MenuItem key={id} more={description} onSelect={() => opening.sample(id)}>
              {label}
            </MenuItem>
          ))}
          <MenuItem more="Generated on your device to test big documents" onSelect={() => opening.sample(LARGE)}>
            Large file (25 MB)
          </MenuItem>
        </>
      ) : (
        <MenuItem more={pair ? "An order before and after delivery" : "A short text in the chosen notation"} onSelect={() => opening.sample("")}>
          Sample
        </MenuItem>
      )}
      <hr />
      <MenuItem chosen={remember} stays more="Documents stay in this browser until you clear them" onSelect={() => drafts.setRemember(!remember)}>
        Remember my work
      </MenuItem>
    </Menu>
  );
}

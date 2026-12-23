import { t } from "@/i18n";
import { toast, type ToastOptions } from "@/kit";
import { NOTATIONS } from "@/lib/files";
import type { AsJson, Incoming } from "@/lib/incoming";
import { countLabel } from "@/lib/words";
import { NoteList } from "./note-list";

/** How the letters of a file were read, when that was not plain UTF-8: saving will write them in another way. */
export function sayLetters({ name, file }: Incoming): void {
  const options = { id: `letters-${name}`, duration: 14_000 };
  if (file?.coding) toast.info(t("{name} was written in {coding}. What you save here is UTF-8, as JSON wants it.", { name, coding: file.coding }), options);
  else if (file?.lost) toast.warning(countLabel(file.lost, "One letter of {name} is broken in the file itself. It shows as �.", "{count} letters of {name} are broken in the file itself. They show as �.", { vars: { name } }), options);
}

/** A text in another notation is JSON now. Says so, and what could not be carried over exactly. */
export function sayRead({ name }: Pick<Incoming, "name">, { from, notes }: AsJson, action?: ToastOptions["action"]): void {
  if (from === "json") return;
  toast.info(t("{name} was read as {format} and is JSON now.", { name, format: NOTATIONS[from] }), {
    id: "read-as",
    duration: 12_000 + 3000 * notes.length,
    description: notes.length ? <NoteList notes={notes} className="note-lines" /> : undefined,
    action,
  });
}

import type { Note } from "@/lib/json/notes";
import { sayNote } from "@/lib/words";

/** What a conversion could not carry over exactly, one sentence for each. */
export const NoteList = ({ notes, className }: { notes: readonly Note[]; className?: string }) => (
  <ul className={className ?? "note-list"} data-user-content="">
    {notes.map((note) => (
      <li key={note.kind}>{sayNote(note)}</li>
    ))}
  </ul>
);

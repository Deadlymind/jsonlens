import { StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

/** What the rest of the page points out in the text. All places count from the start of the editor. */
export interface Marks {
  /** The value that is selected everywhere. */
  chosen: { from: number; to: number } | null;
  faults: readonly number[];
  found: readonly (readonly [from: number, to: number])[];
}

export const setMarks = StateEffect.define<Partial<Marks>>();

const field = StateField.define<Marks>({
  create: () => ({ chosen: null, faults: [], found: [] }),
  update(value, transaction) {
    let next = value;
    if (transaction.docChanged) {
      // Until the text was read again the marks move along with it.
      const { changes } = transaction;
      const { chosen } = value;
      next = {
        chosen: chosen ? { from: changes.mapPos(chosen.from, -1), to: changes.mapPos(chosen.to, 1) } : null,
        faults: value.faults.map((at) => changes.mapPos(at)),
        found: value.found.map(([from, to]) => [changes.mapPos(from, 1), changes.mapPos(to, -1)] as const),
      };
    }
    for (const effect of transaction.effects) if (effect.is(setMarks)) next = { ...next, ...within(transaction.state, effect.value) };
    return next;
  },
});

/** Places that are not in this text would stop the editor. */
function within(state: EditorState, { chosen, faults, found }: Partial<Marks>): Partial<Marks> {
  const { length } = state.doc;
  const keep = (at: number) => Math.min(length, Math.max(0, at));
  return {
    ...(chosen === undefined ? null : { chosen: chosen && chosen.to > 0 && chosen.from < length ? { from: keep(chosen.from), to: keep(chosen.to) } : null }),
    ...(faults ? { faults: faults.filter((at) => at >= 0 && at <= length) } : null),
    ...(found ? { found: found.filter(([from, to]) => to > 0 && from < length).map(([from, to]) => [keep(from), keep(to)] as const) } : null),
  };
}

const chosenText = Decoration.mark({ class: "cm-chosen" });
const chosenLine = Decoration.line({ class: "cm-chosen-line" });
const foundText = Decoration.mark({ class: "cm-found" });
const faultText = Decoration.mark({ class: "cm-fault" });
const faultLine = Decoration.line({ class: "cm-fault-line" });

function decorate(view: EditorView): DecorationSet {
  const { doc } = view.state;
  const { chosen, faults, found } = view.state.field(field);
  const out: Range<Decoration>[] = [];
  const mark = (what: Decoration, from: number, to: number) => {
    if (to > from) out.push(what.range(from, to));
  };
  for (const { from, to } of view.visibleRanges) {
    if (chosen && chosen.to >= from && chosen.from <= to) {
      const first = Math.max(from, chosen.from);
      const last = Math.min(to, chosen.to);
      if (doc.lineAt(chosen.from).to >= chosen.to) mark(chosenText, first, last);
      else
        for (let at = first; at <= last; ) {
          const line = doc.lineAt(at);
          out.push(chosenLine.range(line.from));
          at = line.to + 1;
        }
    }
    // Of a branch with many lines only the first one is marked: lines under all of them would say nothing.
    for (const [a, b] of found) if (b > from && a < to) mark(foundText, Math.max(a, from), Math.min(b, to, doc.lineAt(a).to));
  }
  for (const at of faults) {
    const line = doc.lineAt(at);
    if (!view.visibleRanges.some(({ from, to }) => line.to >= from && line.from <= to)) continue;
    out.push(faultLine.range(line.from));
    // A fault at the end of a line is shown under the last character.
    if (at < line.to) mark(faultText, at, at + 1);
    else mark(faultText, Math.max(line.from, at - 1), at);
  }
  return Decoration.set(out, true);
}

export const marks: Extension = [
  field,
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorate(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || update.startState.field(field) !== update.state.field(field)) this.decorations = decorate(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
];

import type { ReactNode } from "react";
import { CodeLines } from "@/components/ui/code-lines";
import type { Around } from "@/lib/json/paint";
import { toDotPath } from "@/lib/json/paths";
import { ARRAY } from "@/lib/json/scan";
import type { Peek } from "@/lib/json/session";
import { holdsLabel, kindLabel, listLabel, numberLabel, pathLabel, placeLabel, shareLabel, sizeLabel } from "@/lib/words";

/** What is under the lens: a value (or a run of items), or the place where reading stopped. */
export type Seen = { kind: "value"; peek: Peek } | { kind: "fault"; around: Around };

const LETTERS = 52;
const short = (text: string) => (text.length <= LETTERS ? text : `…${text.slice(1 - LETTERS)}`);

export const nameOfSeen = ({ path, from, to }: Peek) => (to ? `${toDotPath(path)}[${numberLabel(from)}–${numberLabel(to - 1)}]` : pathLabel(path));
export const factsOfSeen = ({ kind, count, bytes, share, from, to }: Peek) => listLabel([to ? holdsLabel(ARRAY, to - from) : kind <= ARRAY ? holdsLabel(kind, count) : kindLabel(kind), sizeLabel(bytes), shareLabel(share)]);

function Glass({ seen }: { seen: Seen }) {
  if (seen.kind === "value") {
    const { picture, lines, cut } = seen.peek;
    if (picture) return <img className="lens-picture" src={picture} alt="" />;
    return (
      <pre className="lens-code">
        <CodeLines lines={lines} cut={cut} />
      </pre>
    );
  }
  const { around } = seen;
  return (
    <pre className="lens-code fault">
      {around.lines.map((line, k) => (
        <div key={k} className={k === around.at ? "fault-line" : undefined}>
          <i>{around.first + k}</i>
          <span>
            <CodeLines lines={[line]} />
            {k === around.at ? <b style={{ insetInlineStart: `${around.column}ch` }} /> : null}
          </span>
        </div>
      ))}
    </pre>
  );
}

/** The round glass with the path along its upper rim and the facts along the lower one. */
export function LensFace({ seen, children }: { seen: Seen; children?: ReactNode }) {
  const top = seen.kind === "value" ? nameOfSeen(seen.peek) : placeLabel(seen.around.first + seen.around.at);
  const bottom = seen.kind === "value" ? factsOfSeen(seen.peek) : "";
  return (
    <>
      <svg className="lens-rim" viewBox="0 0 340 340" aria-hidden="true">
        <defs>
          <path id="lens-top" d="M22 170A148 148 0 0 1 318 170" />
          <path id="lens-bottom" d="M12 170A158 158 0 0 0 328 170" />
        </defs>
        <circle className="lens-edge" cx="170" cy="170" r="168" />
        <circle className="lens-ring" cx="170" cy="170" r="153" />
        <text className="lens-path">
          <textPath href="#lens-top" startOffset="50%" textAnchor="middle">
            {short(top)}
          </textPath>
        </text>
        <text className="lens-facts">
          <textPath href="#lens-bottom" startOffset="50%" textAnchor="middle">
            {bottom}
          </textPath>
        </text>
      </svg>
      <div className="lens-glass" data-user-content="">
        <Glass seen={seen} />
      </div>
      {children}
    </>
  );
}

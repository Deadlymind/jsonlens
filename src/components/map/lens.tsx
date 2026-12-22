import type { ReactNode } from "react";
import { CodeLines } from "@/components/ui/code-lines";
import { breakLines } from "@/lib/json/labels";
import type { Around } from "@/lib/json/paint";
import { toDotPath } from "@/lib/json/paths";
import { ARRAY } from "@/lib/json/scan";
import type { Peek } from "@/lib/json/session";
import type { Line } from "@/lib/json/write";
import { wrapLines } from "@/lib/json/wrap";
import { rtl } from "@/i18n";
import { factsLabel, holdsLabel, kindLabel, numberLabel, pathLabel, placeLabel, shareLabel, sizeLabel } from "@/lib/words";

/** What is under the lens: a value (or a run of items), or the place where reading stopped. */
export type Seen = { kind: "value"; peek: Peek } | { kind: "fault"; around: Around };

const LETTERS = 46;
const short = (text: string) => (text.length <= LETTERS ? text : `…${text.slice(1 - LETTERS)}`);

export const nameOfSeen = ({ path, from, to }: Peek) => (to ? `${toDotPath(path)}[${numberLabel(from)}–${numberLabel(to - 1)}]` : pathLabel(path));
export const factsOfSeen = ({ kind, count, bytes, share, from, to }: Peek) => factsLabel([to ? holdsLabel(ARRAY, to - from) : kind <= ARRAY ? holdsLabel(kind, count) : kindLabel(kind), sizeLabel(bytes), shareLabel(share)]);

/** Letters and lines that fit into the glass at the size for a whole object, and on a small lens. */
const GLASS = { width: 26, lines: 8 };
const SMALL = { width: 24, lines: 7 };
/** Letter sizes for a single value, as shares of the lens: a magnifying glass shows small things large. */
const SIZES = [0.15, 0.115, 0.09, 0.07, 0.055, 0.047, 0.041];

function magnify(text: string): { text: string; size: number } {
  for (const size of SIZES) {
    const letters = Math.floor(0.68 / (size * 0.6));
    const shown = breakLines(text, letters, Math.max(1, Math.floor(0.54 / (size * 1.35))));
    if (shown !== null && (!shown.endsWith("…") || size === SIZES.at(-1))) return { text: shown, size };
  }
  return { text, size: 0.041 };
}

const isBracket = ({ tokens }: Line) => tokens.length === 1 && /^[[\]{}]$/.test(tokens[0].text);
const further = (lines: readonly Line[], by: number) => lines.map((line) => ({ ...line, indent: Math.max(0, line.indent - by) }));

/** What is between the outer brackets. */
function within(lines: readonly Line[]): readonly Line[] {
  if (lines.length < 3 || !isBracket(lines[0])) return lines;
  return further(lines.slice(1, isBracket(lines[lines.length - 1]) ? -1 : undefined), 2);
}

/** The lines without the spaces that all of them begin with. */
function unindented({ lines, column, ...rest }: Around): Around {
  const common = Math.min(...lines.filter(({ tokens }) => tokens.length).map(({ indent }) => indent), column);
  return { ...rest, lines: further(lines, common), column: column - common };
}

function Glass({ seen }: { seen: Seen }) {
  if (seen.kind === "value") {
    const { picture, lines, kind, to } = seen.peek;
    if (picture) return <img className="lens-picture" src={picture} alt="" />;
    if (kind > ARRAY && !to) {
      const [token] = lines[0].tokens;
      const { text, size } = magnify(token.text);
      return (
        <pre className={`lens-value t-${token.tone}`} style={{ fontSize: `calc(var(--d) * ${size})` }}>
          {text}
        </pre>
      );
    }
    const whole = wrapLines(lines, GLASS.width, GLASS.lines);
    const brief = wrapLines(within(lines), SMALL.width, SMALL.lines);
    // The style sheet shows the one that suits the size of the lens.
    return (
      <>
        <pre className="lens-code brief">
          <CodeLines lines={brief.lines} cut={brief.cut || seen.peek.cut} />
        </pre>
        <pre className="lens-code">
          <CodeLines lines={whole.lines} cut={whole.cut || seen.peek.cut} />
        </pre>
      </>
    );
  }
  const around = unindented(seen.around);
  return (
    <pre className="lens-code torn">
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
        <text className="lens-facts" direction={rtl() ? "rtl" : "ltr"}>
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

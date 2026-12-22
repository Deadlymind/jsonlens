import { SHEETS, type Cut } from "./sheets";

/** How far the edge of the break leaves the straight line, step by step. */
const JAG = [0, 9, -6, 12, -11, 4, -13, 8, -4, 13, -9, 6, -12, 10, -7, 3, -10, 12];
const STEP = 27;

type Pair = [x: number, y: number];

/** The rest of a document that could not be read: just characters, beyond a crack. */
export function Fracture({ crack, width, height, rest }: { crack: NonNullable<Cut["crack"]>; width: number; height: number; rest: string }) {
  const { across, at, from } = crack;
  const start = across ? 0 : from;
  const stop = across ? width : height;
  const steps = Math.max(2, Math.round((stop - start) / STEP));
  const edge: Pair[] = Array.from({ length: steps + 1 }, (_, k) => {
    const along = start + ((stop - start) * k) / steps;
    const off = at + JAG[k % JAG.length];
    return across ? [along, off] : [off, along];
  });
  const { corner } = SHEETS.wide;
  const around: Pair[] = across
    ? [[width, height], [0, height]]
    : from > 0 && corner
      ? [[width, height], [width, 0], [(corner.w / SHEETS.wide.width) * width, 0], [(corner.w / SHEETS.wide.width) * width, from]]
      : [[width, height], [width, 0]];
  const percent = ([x, y]: Pair) => `${((x / width) * 100).toFixed(2)}% ${((y / height) * 100).toFixed(2)}%`;
  return (
    <>
      <div className="unread" style={{ clipPath: `polygon(${[...edge, ...around].map(percent).join(",")})` }}>
        <p className="flip" style={across ? { top: `${(at / height) * 100}%` } : { left: `${(at / width) * 100}%` }}>
          {rest}
        </p>
      </div>
      <svg className="crack" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <polyline points={edge.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} />
      </svg>
    </>
  );
}

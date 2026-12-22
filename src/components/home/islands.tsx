"use client";
import { ArrowLeftRight } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { t } from "@/i18n";
import { compareDocuments, patchSteps, type DiffRow } from "@/lib/json/diff";
import { NUMBER, scan, TEXT, NULL } from "@/lib/json/scan";
import { countLabel, factsLabel } from "@/lib/words";
import { useLocale } from "@/use-locale";

const boat = (name: string, seats: number, knots: number, afloat: boolean) => ({ name, seats, knots, afloat });
const crossing = (from: string, to: string, leaves: string, minutes: number) => ({ from, to, leaves, minutes });

const SPRING = {
  valid: "spring 2026",
  boats: [boat("Stubborn Gull", 48, 11.5, true), boat("Second Try", 120, 14, true), boat("Aunt Ingrid", 64, 18.25, true), boat("Maybe", 18, 7.5, false)],
  crossings: [crossing("Hal", "Mir", "07:40", 25), crossing("Mir", "Hal", "08:20", 25), crossing("Hal", "Stokk", "09:15", 70), crossing("Stokk", "Hal", "11:00", 75), crossing("Hal", "Lone", "14:00", 110), crossing("Hal", "Mir", "17:45", 25)],
  fares: { adult: 9.5, child: 4.75, bicycle: 2, sheep: 3, piano: 42 } as Record<string, number>,
};
type Timetable = typeof SPRING;

/** What may have happened over the winter. Each one is a change to a real document, not a drawing. */
const EVENTS: { id: string; label: string; apply: (table: Timetable) => void }[] = [
  { id: "fare", label: "Adults pay one more", apply: (table) => (table.fares.adult = 10.5) },
  { id: "maybe", label: "Maybe floats again", apply: (table) => (table.boats[3].afloat = true) },
  { id: "night", label: "A night boat to Stokk", apply: (table) => table.crossings.push(crossing("Hal", "Stokk", "23:30", 85)) },
  { id: "early", label: "The boat at 07:40 is cancelled", apply: (table) => table.crossings.shift() },
  { id: "piano", label: "No more pianos", apply: (table) => delete table.fares.piano },
];

const SPRING_TEXT = JSON.stringify(SPRING);
const toneOfText = (text: string) => {
  const value = text.replace(/^"(?:[^"\\]|\\.)*": /, "");
  const kind = scan(value.replace(/,$/, "")).kind[0];
  return kind === TEXT ? "text" : kind === NUMBER ? "number" : kind === NULL ? "none" : /^(true|false)/.test(value) ? "bool" : "mark";
};

/** Unchanged lines and changed ones, in turns. */
function runsOf(rows: readonly DiffRow[]): { same: boolean; from: number; rows: DiffRow[] }[] {
  const runs: { same: boolean; from: number; rows: DiffRow[] }[] = [];
  rows.forEach((row, from) => {
    const last = runs.at(-1);
    if (last && last.same === (row.kind === "same")) last.rows.push(row);
    else runs.push({ same: row.kind === "same", from, rows: [row] });
  });
  return runs;
}

function Island({ row }: { row: DiffRow }) {
  const pad = { paddingInlineStart: `${row.depth * 2 + 1}ch` };
  return (
    <>
      {row.left !== null ? (
        <div className="old" style={pad}>
          <del>{row.left}</del>
        </div>
      ) : null}
      {row.right !== null ? (
        <div className="new" style={pad}>
          <ins>{row.right}</ins>
        </div>
      ) : null}
    </>
  );
}

/** Two versions of a timetable: what stayed the same is water, what changed is land. */
export function Islands() {
  useLocale();
  const [chosen, setChosen] = useState<readonly string[]>(["fare", "maybe", "night"]);
  const [swapped, setSwapped] = useState(false);
  const [pointed, setPointed] = useState(-1);

  const { rows, steps, added, removed, changed } = useMemo(() => {
    const table = JSON.parse(SPRING_TEXT) as Timetable;
    for (const event of EVENTS) if (chosen.includes(event.id)) event.apply(table);
    const spring = scan(SPRING_TEXT);
    const summer = scan(JSON.stringify(table));
    const [left, right] = swapped ? [summer, spring] : [spring, summer];
    return { ...compareDocuments(left, right, { full: true, byPosition: false }), steps: patchSteps(left, right, { byPosition: false }) };
  }, [chosen, swapped]);

  const over = (change: number) => ({ onPointerEnter: () => setPointed(change), onPointerLeave: () => setPointed(-1), className: change === pointed ? "lit" : undefined });
  const facts = [
    ...(changed ? [countLabel(changed, "{count} changed", "{count} changed")] : []),
    ...(added ? [countLabel(added, "{count} added", "{count} added")] : []),
    ...(removed ? [countLabel(removed, "{count} removed", "{count} removed")] : []),
  ];

  return (
    <section className="islands" aria-labelledby="islands-title">
      <div className="islands-words">
        <h2 id="islands-title">Changes stand out like islands</h2>
        <p>Two versions of a timetable are compared value by value. Lines that stayed the same sink to thin strokes; the patch on the right turns one version into the other.</p>
        <fieldset>
          <legend>What happened since spring?</legend>
          {EVENTS.map(({ id, label }) => (
            <label key={id} className="check">
              <input type="checkbox" checked={chosen.includes(id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))} />
              {label}
            </label>
          ))}
        </fieldset>
        <button type="button" className="btn small" aria-pressed={swapped} onClick={() => setSwapped(!swapped)}>
          <ArrowLeftRight size={16} aria-hidden="true" />
          Swap the versions
        </button>
      </div>

      <div className="sea">
        <h3>{facts.length ? factsLabel(facts) : t("Nothing changed")}</h3>
        <pre data-user-content="">
          {runsOf(rows).map((run) =>
            run.same ? (
              <div key={run.from} className="water" aria-hidden="true">
                {run.rows.map((row, k) => (
                  <i key={k} className={`w-${toneOfText(row.right ?? "")}`} style={{ marginInlineStart: row.depth * 9, width: Math.max(4, (row.right ?? "").length * 4.2) }} />
                ))}
              </div>
            ) : (
              <div key={run.from} className="land">
                {run.rows.map((row, k) => (
                  <div key={k} {...over(row.change)}>
                    <Island row={row} />
                  </div>
                ))}
              </div>
            ),
          )}
        </pre>
      </div>

      <div className="patch">
        <h3>JSON Patch</h3>
        <pre data-user-content="">
          <div className="patch-edge">{steps.length ? "[" : "[]"}</div>
          {steps.map((step, k) => (
            <Fragment key={k}>
              <div {...over(step.change)}>
                {"  { "}
                <span className="t-name">&quot;op&quot;</span>: <span className="t-text">&quot;{step.op}&quot;</span>, <span className="t-name">&quot;path&quot;</span>: <span className="t-text">{JSON.stringify(step.path)}</span>
                {step.value === undefined ? null : (
                  <>
                    , <span className="t-name">&quot;value&quot;</span>: <span className={`t-${toneOfText(step.value) === "none" ? "null" : toneOfText(step.value)}`}>{step.value}</span>
                  </>
                )}
                {k < steps.length - 1 ? " }," : " }"}
              </div>
            </Fragment>
          ))}
          {steps.length ? <div className="patch-edge">]</div> : null}
        </pre>
      </div>
    </section>
  );
}

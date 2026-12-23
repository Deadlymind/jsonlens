"use client";
import { CircleCheck, Ellipsis, ListChecks, Map as MapIcon, Ruler, TriangleAlert, WandSparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useRef, useState } from "react";
import type { FieldHandle } from "@/components/editor/code-field";
import { Menu, MenuItem } from "@/components/ui/menu";
import { useMedia } from "@/components/ui/use-media";
import { useVirtual } from "@/components/ui/use-virtual";
import { t } from "@/i18n";
import { useDocument } from "@/lib/use-document";
import { countLabel, numberLabel, pathLabel, placeLabel, say, sayFault } from "@/lib/words";
import { useDesk } from "./desk";
import { MapPane } from "./map-pane";
import type { Check, Report, ReportFault } from "./use-check";
import { Views } from "./views";
import type { Checking } from "./work";

const CodeField = dynamic(() => import("@/components/editor/code-field"), { ssr: false, loading: () => <div className="code-host" /> });

type Part = "schema" | "faults" | "map";
const PARTS = [
  { id: "schema", name: "Schema", Icon: Ruler },
  { id: "faults", name: "Faults", Icon: ListChecks },
  { id: "map", name: "Map", Icon: MapIcon },
] as const;

function Faults({ report, onRule }: { report: Report; onRule: (fault: ReportFault) => void }) {
  const { doc } = useDesk();
  const { selection } = useDocument(doc);
  const coarse = useMedia("(pointer: coarse)");
  const height = coarse ? 76 : 68;
  const { faults } = report;
  const { attach, from, to } = useVirtual(faults.length, height);
  return (
    <div ref={attach} className="rows faults" role="list" aria-label={t("Faults")} data-user-content="" translate="no">
      <div role="presentation" style={{ height: faults.length * height }}>
        {faults.slice(from, to).map((fault, k) => (
          <div key={from + k} role="listitem" className={selection?.node === fault.node ? "fault chosen" : "fault"} style={{ top: (from + k) * height, height }}>
            <button type="button" className="fault-place" onClick={() => void doc.goTo(fault.node, "tool")}>
              <b className="data">{pathLabel(fault.path)}</b>
              <span>
                {sayFault(fault)}
                {fault.because?.[0] ? ` (${sayFault(fault.because[0])})` : ""}
              </span>
            </button>
            <button type="button" className="fault-rule data" translate="no" title={t("Show the rule in the schema")} onClick={() => onRule(fault)}>
              {fault.rule === "oneOfSeveral" ? "oneOf" : fault.rule === "false" ? "false" : fault.rule}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const PROBLEMS = {
  pattern: "This pattern cannot be read: {text}",
  reference: "This reference leads nowhere: {text}",
  address: "This schema is somewhere else and is not loaded: {text}",
  type: "There is no such type: {text}",
};

/** A schema beside the document it describes. What breaks a rule is a sentence in the list and a bright block on the map. */
export function SchemaTool({ checking, check, onChange, onInfer }: { checking: Checking; check: Check; onChange: (next: Checking) => void; onInfer: (options: Checking["options"]) => void }) {
  const { doc } = useDesk();
  const { summary } = useDocument(doc);
  const field = useRef<FieldHandle>(null);
  const [part, setPart] = useState<Part>("faults");
  const { schema, options } = checking;
  const { outcome, report } = check;
  const wrong = outcome && outcome.error !== null ? outcome.error : null;
  const marks = useMemo(() => [...new Set(report?.faults.map(({ node }) => node))].sort((a, b) => a - b), [report]);
  const choose = (change: Partial<Checking["options"]>) => onInfer({ ...options, ...change });
  const broken = Boolean(summary?.faultCount);

  return (
    <div className="panes schema" data-part={part}>
      <section className="pane schema-text" data-part="schema" aria-label="Schema">
        <div className="pane-head">
          <h2>Schema</h2>
          <button type="button" className="btn small" disabled={broken || summary?.empty} onClick={() => onInfer(options)}>
            <WandSparkles size={16} aria-hidden="true" />
            Write it from the data
          </button>
          <Menu label="How the schema is written" className="icon-btn" button={<Ellipsis size={20} aria-hidden="true" />} end>
            <p className="menu-title">Write it from the data with</p>
            <MenuItem stays chosen={options.formats} more="Dates, addresses and links" onSelect={() => choose({ formats: !options.formats })}>
              Formats
            </MenuItem>
            <MenuItem stays chosen={options.choices} more="When a text only takes a few values" onSelect={() => choose({ choices: !options.choices })}>
              Lists of choices
            </MenuItem>
            <MenuItem stays chosen={options.closed} more="Keys that are not in the data become faults" onSelect={() => choose({ closed: !options.closed })}>
              No other keys
            </MenuItem>
          </Menu>
        </div>
        <CodeField ref={field} label={t("JSON Schema")} hint={t("Paste a JSON Schema here, or let one be written from the data")} notation="json" value={schema.text} fault={wrong?.offset ?? null} onChange={(text) => onChange({ ...checking, schema: { ...schema, text } })} />
        {wrong ? (
          <p className="field-fault" role="status">
            <button type="button" className="plain" onClick={() => field.current?.show(wrong.offset)}>
              {placeLabel(wrong.line, wrong.column)}
            </button>{" "}
            <span>{say(wrong.said)}</span>
          </p>
        ) : null}
      </section>

      <section className="pane schema-faults" data-part="faults" aria-label="Faults">
        <div className="pane-head">
          <h2 data-user-content="">{report ? (report.total ? countLabel(report.total, "{count} fault", "{count} faults") : t("No faults")) : t("Faults")}</h2>
        </div>
        {report ? (
          report.total ? (
            <Faults report={report} onRule={(fault) => {
              setPart("schema");
              field.current?.show(fault.ruleOffset);
            }} />
          ) : report.problems.length ? (
            <div className="schema-fits part">
              <TriangleAlert size={30} aria-hidden="true" />
              <p>Not everything could be checked.</p>
              <p>No fault was found, but parts of the schema could not be used. They are listed below.</p>
            </div>
          ) : (
            <div className="schema-fits">
              <CircleCheck size={30} aria-hidden="true" />
              <p>{report.skipped.length ? "The document fits every rule that was checked." : "The document fits the schema."}</p>
              <p>Change a rule in the schema, or a value in the document, and see what breaks.</p>
            </div>
          )
        ) : (
          <p className="pane-empty">{broken ? "Mend the document first: only valid JSON can be checked." : summary?.empty ? "Paste or open a document first." : wrong ? "The schema itself is not valid JSON yet." : schema.text.trim() ? "Working…" : "Without a schema there is nothing to check."}</p>
        )}
        {report && report.total > report.faults.length ? <p className="table-facts" data-user-content="">{t("Only the first {count} are listed.", { count: numberLabel(report.faults.length) })}</p> : null}
        {report?.problems.map((problem) => (
          <p key={problem.at} className="field-fault" data-user-content="">
            {t(PROBLEMS[problem.what], { text: problem.text })}
          </p>
        ))}
        {report?.skipped.length ? (
          <p className="table-facts" data-user-content="">
            {t("Not checked: {list}", { list: report.skipped.join(", ") })}
          </p>
        ) : null}
      </section>

      <MapPane title="Where the faults are" marks={marks} only={null} />

      <Views list={PARTS} shown={part} onShow={setPart} />
    </div>
  );
}

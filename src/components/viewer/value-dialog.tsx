"use client";
import { useId, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { t } from "@/i18n";
import { messageOf } from "@/lib/attempt";
import { ARRAY, FALSE, NULL, NUMBER, OBJECT, TEXT, TRUE, scan } from "@/lib/json/scan";
import { pathLabel, placeLabel, say } from "@/lib/words";
import { useDesk, type ValueRequest } from "./desk";

type Kind = "text" | "number" | "bool" | "null" | "json";
const KINDS: readonly (readonly [Kind, string])[] = [
  ["text", "Text"],
  ["number", "Number"],
  ["bool", "True or false"],
  ["null", "Null"],
  ["json", "Object or list"],
];
const kindOf = (kind: number): Kind => (kind <= ARRAY ? "json" : kind === TEXT ? "text" : kind === NUMBER ? "number" : kind === NULL ? "null" : "bool");

/** A branch is written further in than it has to be here. */
const outdented = (json: string) => {
  const base = /\n([ \t]+)[}\]]$/.exec(json)?.[1];
  return base ? json.replaceAll(`\n${base}`, "\n") : json;
};

/** What somebody wrote, as JSON, or why that does not work. */
function jsonOf(kind: Kind, typed: string, yes: boolean): { value: string } | { fault: string } {
  if (kind === "text") return { value: JSON.stringify(typed) };
  if (kind === "bool") return { value: String(yes) };
  if (kind === "null") return { value: "null" };
  if (!typed.trim()) return { fault: kind === "number" ? t("Write a number first.") : t("Write an object or a list first.") };
  const doc = scan(typed.trim());
  if (kind === "number") return doc.length === 1 && doc.kind[0] === NUMBER && !doc.faultCount ? { value: typed.trim() } : { fault: t("This is not a number in JSON. Write it like 48, -3.5 or 1e6.") };
  const [fault] = doc.faults;
  return fault ? { fault: `${placeLabel(fault.line, fault.column)}: ${say(fault.message)}` } : { value: typed };
}

/** Change a value with everything that belongs to it, or write a new one. */
export function ValueDialog({ request, onClose }: { request: ValueRequest; onClose: () => void }) {
  const { doc } = useDesk();
  const id = useId();
  const old = request.do === "change" ? request.detail : null;
  const named = request.do === "change" ? request.detail.inside === OBJECT : request.parent.kind === OBJECT;
  const [name, setName] = useState(old?.name ?? "");
  const [kind, setKind] = useState<Kind>(old ? kindOf(old.kind) : "text");
  const [typed, setTyped] = useState(request.do === "change" && request.detail.kind !== NULL && request.detail.kind !== TRUE && request.detail.kind !== FALSE ? (request.detail.kind <= ARRAY ? outdented(request.content) : request.content) : "");
  const [yes, setYes] = useState(old?.kind !== FALSE);
  const [fault, setFault] = useState<{ on: "name" | "value"; message: string } | null>(null);

  const save = async () => {
    const written = jsonOf(kind, typed, yes);
    if ("fault" in written) {
      setFault({ on: "value", message: written.fault });
      return;
    }
    const { value } = written;
    try {
      if (request.do === "change") await doc.edit((node) => ({ do: "change", node, name: named ? name : null, value }), { origin: "path", label: t("Change {name}", { name: pathLabel(request.detail.path) }) });
      else await doc.edit(() => ({ do: "add", parent: request.parent.node, at: request.at, name: named ? name : null, value }), { origin: "path", label: named ? t("Add {name}", { name }) : t("Add an item") });
      onClose();
    } catch (error) {
      setFault({ on: named ? "name" : "value", message: messageOf(error) });
    }
  };

  const faultOn = (what: "name" | "value") =>
    fault?.on === what ? (
      <p id={`${id}-fault`} className="value-fault" role="alert">
        {fault.message}
      </p>
    ) : null;
  const place = request.do === "change" ? request.detail.path : request.parent.path;
  return (
    <Modal title={request.do === "change" ? "Change the value" : named ? "Add a key" : "Add an item"} onClose={onClose} className="value-dialog">
      <form
        className="value-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="value-place data" data-user-content="" translate="no">
          {pathLabel(place)}
        </p>
        {named ? (
          <label className="value-row">
            <span>Name</span>
            <input className="field data" translate="no" value={name} autoFocus={request.do === "add"} spellCheck={false} autoComplete="off" autoCapitalize="off" aria-invalid={fault?.on === "name"} aria-describedby={fault?.on === "name" ? `${id}-fault` : undefined} onChange={(event) => (setName(event.target.value), setFault(null))} />
            {faultOn("name")}
          </label>
        ) : null}
        <div className="choice" role="group" aria-label="Type of the value">
          {KINDS.map(([one, label]) => (
            <button key={one} type="button" aria-pressed={kind === one} onClick={() => (setKind(one), setFault(null))}>
              {label}
            </button>
          ))}
        </div>
        {kind === "bool" ? (
          <div className="choice" role="group" aria-label="Value">
            {[true, false].map((one) => (
              <button key={String(one)} type="button" aria-pressed={yes === one} onClick={() => setYes(one)}>
                {one ? "True" : "False"}
              </button>
            ))}
          </div>
        ) : kind === "null" ? (
          <p>Null stands for “nothing here”.</p>
        ) : kind === "number" ? (
          <input className="field data" translate="no" aria-label={t("Value")} inputMode="decimal" autoComplete="off" autoFocus={request.do === "change"} value={typed} aria-invalid={fault?.on === "value"} aria-describedby={fault?.on === "value" ? `${id}-fault` : undefined} onChange={(event) => (setTyped(event.target.value), setFault(null))} />
        ) : (
          <textarea
            className={kind === "json" ? "field paste-field data" : "field paste-field"}
            translate={kind === "json" ? "no" : undefined}
            aria-label={t("Value")}
            rows={kind === "json" || typed.length > 200 ? 10 : 4}
            autoFocus={request.do === "change"}
            spellCheck={false}
            dir={kind === "json" ? "ltr" : "auto"}
            value={typed}
            aria-invalid={fault?.on === "value"}
            aria-describedby={fault?.on === "value" ? `${id}-fault` : undefined}
            onChange={(event) => (setTyped(event.target.value), setFault(null))}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              void save();
            }}
          />
        )}
        {faultOn("value")}
        <div className="dialog-end">
          <button type="submit" className="btn main">
            {request.do === "change" ? "Save the value" : "Add"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

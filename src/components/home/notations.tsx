"use client";
import { useMemo, useState, type FocusEvent, type PointerEvent } from "react";
import { CodeLines } from "@/components/ui/code-lines";
import { planEdit } from "@/lib/json/edit";
import { applyPatches } from "@/lib/json/patches";
import { childrenOf, FALSE, isInside, nameOf, TEXT, textOf, TRUE, rawOf, scan } from "@/lib/json/scan";
import { typedValue } from "@/lib/json/typed";
import { writeTypes } from "@/lib/json/types-write";
import { LineSink, styleOf, writeJson, type Sink } from "@/lib/json/write";
import { writeYaml } from "@/lib/json/yaml-write";

const START = `[
  { "boat": "Stubborn Gull", "built": 1978, "knots": 11.5, "afloat": true },
  { "boat": "Aunt Ingrid", "built": 2009, "knots": 18.25, "afloat": true },
  { "boat": "Maybe", "built": 1969, "knots": 7.5, "afloat": false }
]`;

const linesOf = (write: (sink: Sink) => void) => {
  const sink = new LineSink();
  write(sink);
  return sink.finish();
};

/** One list in four notations. Whatever is changed in the table changes everywhere, and pointing works across all four. */
export function Notations() {
  const [text, setText] = useState(START);
  /** The value the reader points at. */
  const [pointed, setPointed] = useState(-1);
  const doc = useMemo(() => scan(text), [text]);
  const panes = useMemo(
    () => ({
      json: linesOf((sink) => writeJson(doc, 0, styleOf("2"), sink)),
      yaml: linesOf((sink) => writeYaml(doc, 0, sink)),
      types: linesOf((sink) => writeTypes(doc, "Fleet", sink)),
    }),
    [doc],
  );
  const rows = childrenOf(doc, 0);
  const columns = childrenOf(doc, rows[0]).map((node) => nameOf(doc, node) as string);

  const lit = (node: number) => pointed > 0 && node > 0 && isInside(doc, node, pointed);
  /** Types describe all rows at once: there the member with the same name lights up. */
  const litType = (node: number) => pointed > 0 && node > 0 && (doc.parent[pointed] === 0 || nameOf(doc, node) === nameOf(doc, pointed));

  const nodeUnder = (event: PointerEvent | FocusEvent) => {
    const holder = event.target instanceof Element ? event.target.closest("[data-node]") : null;
    return holder ? Number(holder.getAttribute("data-node")) : -1;
  };
  const change = (node: number, value: string) => setText(applyPatches(text, planEdit(doc, { do: "set", node, value }).patches));

  return (
    <section className="notations" aria-labelledby="notations-title">
      <header>
        <h2 id="notations-title">One list, four notations</h2>
        <p>Change a cell and the other three follow. Type a word where a number was, and see what happens to the types.</p>
      </header>
      <div className="notation-sheet" onPointerOver={(event) => setPointed(nodeUnder(event))} onPointerLeave={() => setPointed(-1)} onFocus={(event) => setPointed(nodeUnder(event))} onBlur={() => setPointed(-1)}>
        <div className="pane-table">
          <h3>Table</h3>
          <div className="pane-scroll">
            <table data-user-content="" translate="no">
              <thead>
                <tr>
                  {columns.map((name) => (
                    <th key={name} scope="col">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row}>
                    {childrenOf(doc, row).map((node, k) => {
                      const kind = doc.kind[node];
                      const label = `${columns[k]}, ${textOf(doc, row + 1)}`;
                      return (
                        <td key={k} data-node={node} className={lit(node) ? "lit" : undefined}>
                          {kind === TRUE || kind === FALSE ? (
                            <label className="check">
                              <input type="checkbox" aria-label={label} checked={kind === TRUE} onChange={(event) => change(node, String(event.target.checked))} />
                              <span className="t-bool">{rawOf(doc, node)}</span>
                            </label>
                          ) : (
                            <input
                              className={kind === TEXT ? "t-text" : "t-number"}
                              aria-label={label}
                              spellCheck={false}
                              autoComplete="off"
                              value={kind === TEXT ? textOf(doc, node) : rawOf(doc, node)}
                              onChange={(event) => change(node, typedValue(event.target.value))}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="pane-types">
          <h3>TypeScript</h3>
          <pre data-user-content="">
            <CodeLines lines={panes.types} lit={litType} />
          </pre>
        </div>
        <div className="pane-json">
          <h3>JSON</h3>
          <pre data-user-content="">
            <CodeLines lines={panes.json} lit={lit} />
          </pre>
        </div>
        <div className="pane-yaml">
          <h3>YAML</h3>
          <pre data-user-content="">
            <CodeLines lines={panes.yaml} lit={lit} />
          </pre>
        </div>
      </div>
    </section>
  );
}

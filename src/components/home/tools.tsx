import Link from "next/link";

const TOOLS = [
  { href: "/viewer/", name: "Inspect", words: "Text, tree and map of the same document side by side. Choose a value in one and the other two go there. Everything can be edited, and undone." },
  { href: "/viewer/?tab=table", name: "Table", words: "Any list opens as a table: sort it, filter it, hide columns, change cells, and save what is left as CSV or JSON." },
  { href: "/viewer/?tab=diff", name: "Compare", words: "Two versions side by side, matched by what the items are and not by where they stand. Copy the difference as JSON Patch." },
  { href: "/viewer/?tab=convert", name: "Convert", words: "YAML, CSV and JSON Lines in; YAML, CSV, JSON Lines and TypeScript out. Long numbers keep every digit." },
  { href: "/viewer/?tab=schema", name: "Schema", words: "Write a JSON Schema from your data, or check the data against one. Every fault is a sentence that leads to the value." },
];

/** The other tools, as the table of contents they are. */
export function Tools() {
  return (
    <section className="toolbook" id="features" aria-labelledby="tools-title">
      <h2 id="tools-title">In the viewer</h2>
      <ul>
        {TOOLS.map(({ href, name, words }) => (
          <li key={name}>
            <Link href={href} prefetch={false}>
              <strong>{name}</strong>
              <span>{words}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

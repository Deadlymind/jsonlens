export const site = {
  name: "JSONLens",
  title: "JSONLens: see, edit, compare and convert JSON",
  description:
    "Free JSON viewer that draws your document to scale. Read it as text, tree, table and map, edit it with undo, ask it with JSONPath, compare versions, check schemas, mend broken JSON and convert it. Files stay on your device.",
  /** Set NEXT_PUBLIC_SITE_URL at build time to the address the site is served from. */
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  source: "https://github.com/Deadlymind/jsonlens",
  loadout: "https://deadlymind.com/loadout",
  keywords: [
    "json viewer",
    "json editor",
    "json formatter",
    "json validator",
    "json diff",
    "json treemap",
    "json schema validator",
    "json to yaml",
    "json to csv",
    "json to typescript",
    "jsonpath tester",
    "repair json",
    "large json viewer",
    "json lines viewer",
  ],
};

export const pages = [
  { href: "/viewer/", title: "Viewer" },
  { href: "/faq/", title: "FAQ" },
  { href: "/privacy/", title: "Privacy" },
];

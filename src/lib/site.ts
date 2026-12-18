export const siteConfig = {
  name: "JSONLens",
  tagline: "Free online JSON viewer, formatter & diff",
  description:
    "View, format, validate, query, compare and convert JSON in your browser for free. Tree view with search, JSONPath queries, structural diff, JSON to YAML, CSV and TypeScript, and a repair tool for broken JSON. Handles large files. Your data never leaves your device.",
  /** Set NEXT_PUBLIC_SITE_URL at build time to your production URL. */
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  keywords: [
    "json viewer",
    "json formatter",
    "json validator",
    "json diff",
    "json to yaml",
    "json to csv",
    "json to typescript",
    "jsonpath tester",
    "repair json",
    "large json viewer",
    "json beautifier",
  ],
};

export const navLinks = [
  { href: "/#features", label: "Features" },
  { href: "/faq/", label: "FAQ" },
  { href: "/privacy/", label: "Privacy" },
];

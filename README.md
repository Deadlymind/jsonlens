# JSONLens

**Live site: [jsonlens.deadlymind.com](https://jsonlens.deadlymind.com)**

A free JSON viewer, formatter, validator, diff and converter that runs entirely in the browser. There is no backend, database, authentication or paid API: documents are parsed, compared and converted on the user's device, in a Web Worker.

## Two designs

Two designs of this app live at the same address: the classic one, which visitors see first, and the new one. The button in the header changes between them, and a cookie remembers the choice. This branch holds the classic design; the new one is in the branch [`new-design`](https://github.com/Deadlymind/jsonlens/tree/new-design). `.github/workflows/publish.yml` builds both and publishes them together, and `src/design/` explains how the change works.

## Features

- **Input**: paste, type, open a file or drag and drop one anywhere on the page. The editor (CodeMirror 6) has line numbers, syntax colouring, code folding, bracket matching and search (Ctrl+F).
- **Format**: pretty-print with 2 spaces, 4 spaces or tabs, minify, sort keys alphabetically, escape text as a JSON string, or unescape a JSON string.
- **Validate**: the first error is reported with its exact line and column and a plain-language message ("Trailing comma: remove the comma before }"). Click it to jump to the position.
- **Try to repair**: fixes trailing and missing commas, single and curly quotes, unquoted property names, comments, Python and JavaScript literals (`True`, `None`, `undefined`, `NaN`), hexadecimal numbers, brackets left open at the end, and several top-level values in a row (JSON Lines).
- **Tree view**: collapsible nodes with type badges and item counts, expand all, collapse all or expand to a depth, and full keyboard navigation (arrow keys, Home, End, Enter).
- **Search**: find text in keys and values anywhere in the document and step through the matches. The path to each match is opened automatically.
- **Copy from the tree**: select a node to copy its value, its dot path (`items[0].sku`) or its JSONPath (`$.items[0].sku`).
- **JSONPath queries**: RFC 9535 syntax with wildcards, recursive descent, slices, unions and filters (`$.items[?(@.price > 30 && @.tags)]`), the `length()`, `count()`, `match()` and `search()` functions, and the `=~ /regex/` operator. Results are shown as values or as paths.
- **Diff**: compare two documents structurally, side by side. Object key order and whitespace are ignored; each difference is marked as added, removed or changed, with previous and next navigation. Unchanged branches are folded.
- **Convert**
  - JSON to YAML and YAML to JSON
  - JSON to CSV and CSV to JSON for arrays of objects, with nested keys flattened to dotted columns (`profile.team`, `tags.0`) and rebuilt on the way back; comma, semicolon, tab or pipe separators
  - JSON (or YAML, or CSV) to TypeScript interfaces, with optional properties and union types inferred from the data
- **Large files**: parsing, formatting, search, queries and diffs run off the main thread, and the tree is virtualised, so a file of tens of MB stays responsive. The status bar shows the size, node count, depth and parse time. Above 5 MB the editor shows a read-only preview of the start of the file while everything else works on the whole document.
- **Output**: every result (formatted JSON, query results, converted documents, generated types) can be copied or downloaded.
- **Samples**: an order, a user list, GeoJSON, a minified document, a broken document to repair, and a generated 25 MB event log.
- **Remembers the last input** in `localStorage` (documents up to about 1.5 MB), with a Clear button and a setting to turn it off.
- **Pages and SEO**: landing page, FAQ (with FAQPage JSON-LD), privacy policy, light and dark mode, Open Graph image, `sitemap.xml`, `robots.txt` and a web manifest.

## Tech stack

Next.js 16 (App Router, static export) · TypeScript · Tailwind CSS v4 · shadcn/ui (Radix) · CodeMirror 6 · yaml · PapaParse · Lucide icons · next-themes · Sonner

## Getting started

Requirements: Node.js 20.9 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. Try http://localhost:3000/viewer/?sample=order to load a sample document, or http://localhost:3000/viewer/?tab=diff&sample=diff for the diff.

### Scripts

| Script              | What it does                                                         |
| ------------------- | -------------------------------------------------------------------- |
| `npm run dev`       | Starts the development server                                        |
| `npm run build`     | Builds the static site into `out/`                                   |
| `npm start`         | Serves `out/` locally (runs `npx serve`)                             |
| `npm run lint`      | Runs ESLint                                                          |
| `npm run typecheck` | Generates route types and runs `tsc --noEmit`                        |
| `npm run check`     | Runs lint, type check and build together                             |

## Configuration

| Variable               | Purpose                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL` | Your production URL, for example `https://jsonlens.example.com`. Used for canonical URLs, Open Graph, the sitemap and robots.txt. Defaults to `http://localhost:3000`. **Set it at build time.** |

```bash
NEXT_PUBLIC_SITE_URL=https://your-domain.com npm run build
```

On Windows PowerShell:

```powershell
$env:NEXT_PUBLIC_SITE_URL="https://your-domain.com"; npm run build
```

## Deployment

`next.config.ts` sets `output: "export"`, so `npm run build` produces a fully static site in `out/` that any static host can serve. The site uses trailing slashes (`/viewer/` maps to `/viewer/index.html`), so no rewrites are needed.

### Vercel

1. Import the repository in Vercel. The Next.js preset is detected automatically.
2. Add the `NEXT_PUBLIC_SITE_URL` environment variable.
3. Deploy. Vercel serves the static export.

### Netlify

- Build command: `npm run build`
- Publish directory: `out`
- Environment variable: `NEXT_PUBLIC_SITE_URL`

### Cloudflare Pages

- Framework preset: None
- Build command: `npm run build`
- Build output directory: `out`
- Environment variables: `NEXT_PUBLIC_SITE_URL`, and `NODE_VERSION=20` if needed

### GitHub Pages

Deploy the `out/` folder, for example with the `actions/upload-pages-artifact` and `actions/deploy-pages` actions after running `npm ci && npm run build`. Add an empty `out/.nojekyll` file so the `_next` folder is served.

The site expects to be served from the root of a domain (a custom domain or a `username.github.io` repository). To serve it from a project subpath such as `/jsonlens`, add `basePath: "/jsonlens"` to `next.config.ts`, include the subpath in `NEXT_PUBLIC_SITE_URL`, and update the absolute asset paths in `src/app/manifest.ts` and the sitemap link in `src/components/site/site-footer.tsx`.

### Any other static host (S3, nginx, Apache, …)

Upload the contents of `out/`. Serve `404.html` for unknown paths. For nginx:

```nginx
location / {
  try_files $uri $uri/ $uri.html =404;
}
error_page 404 /404.html;
```

### Building on Windows

`npm run build` runs `scripts/fix-export.mjs` after `next build`. Next.js 16.5 writes the per-page prefetch files of a static export into nested folders when it runs on Windows, while the browser asks for them by a dotted file name, which leaves pages blank after an in-site navigation. The script renames those files. It changes nothing on Linux and macOS, where the export is already correct.

## Project structure

```
src/
  app/
    (marketing)/          Landing page, FAQ and privacy (shared header and footer)
    viewer/               The tool: Inspect, Diff and Convert
    layout.tsx            Root layout, metadata, theme and toasts
    sitemap.ts, robots.ts, manifest.ts, icon.svg
  components/
    lens/                 Workspace, editor, tree view, query, diff and convert panels
    site/                 Header, footer, logo, theme toggle
    ui/                   shadcn/ui components
  lib/
    json/
      engine.worker.ts    The Web Worker: holds the parsed document and answers requests
      client.ts           Promise wrapper around the worker
      validate.ts         Strict JSON scanner that reports line, column and a readable message
      repair.ts           Forgiving parser used by "Try to repair"
      tree.ts             Flat list of visible tree rows: expand, collapse, search, reveal
      jsonpath.ts         JSONPath parser and evaluator
      diff.ts             Structural diff that produces side-by-side rows
      convert.ts          YAML and CSV reading and writing
      typescript.ts       TypeScript interface generation
      transform.ts        Sort keys, statistics, formatting helpers
      samples.ts          Sample documents and the large-file generator
scripts/fix-export.mjs    Post-build fix for static exports built on Windows
public/og.png             Open Graph image
```

The page never holds the parsed document. The worker keeps it, together with a flat list of the tree rows that are currently visible, and the tree view asks only for the rows on screen. Expanding a node splices its children into that list; collapsing removes them. This is what keeps a document with a million nodes scrollable.

## Privacy

Nothing a user pastes or opens is sent anywhere. The app is static HTML, CSS and JavaScript. Files are read with the browser File API and downloads are generated locally. `localStorage` holds the theme, the preferred indentation and, unless the user turns it off, the last document in the viewer.

## Limitations

- The practical size limit is the device's memory. Files of tens of MB work well; several hundred MB will not. Files over 200 MB are refused.
- The tree shows at most 600,000 rows at once (a browser limit on scroll height). "Expand all" on a larger document leaves the remaining branches closed, and they can still be opened one by one.
- Numbers follow JavaScript rules: integers beyond 2^53 and very long decimals lose precision when a document is re-formatted. Viewing and validating never change the text.
- The diff compares array items by position, so inserting an item at the start of an array shows every later item as changed.
- CSV flattening uses dots in column names, so property names that already contain dots do not round-trip.
- Repair is a best guess. It drops comments and re-formats the document, so review the result.

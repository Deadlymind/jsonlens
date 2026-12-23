![A JSON document drawn as a map of coloured blocks, with a round lens that shows what is under it](.github/screenshot.jpg)

# JSONLens

**[jsonlens.deadlymind.com](https://jsonlens.deadlymind.com)**

JSONLens draws a JSON document to scale: every value is a block, and its area is its bytes. A lens shows what is under it. Around that map is a complete workspace for reading, editing, comparing, checking and converting JSON. It is free, has no account, and nothing you open leaves your browser.

## What it can do

- **Text, tree and map of one document.** Choose a value in one of them and the others follow. The path is always on top, the search always in the same place.
- **Edit in the tree and in the table**: change, add, rename, remove, duplicate and reorder values. Every change is written back into the text with its spacing kept, and every step can be undone.
- **The map** zooms with a click, the wheel or the keys, and puts long lists together in runs, so a file of 25 MB is one picture too.
- **Mend broken JSON**: the fracture shows on the map, with line, column and a plain sentence. "Mend it" repairs commas, quotes, names, comments, Python words, cut-off endings and more, lists what it did, shows the old and the new words where it had to guess, and touches nothing else.
- **Search** words, or ask with JSONPath (RFC 9535, plus `=~` for regular expressions). Matches light up in all views and can be copied or saved.
- **Table** for every list: sort, filter (`>40`, `!draft`, `=`), hide columns, change cells, save as CSV, JSON or JSON Lines.
- **Compare** two versions value by value. Items of a list are matched by their id or their content, not only by position, and in long texts the words that differ are marked. Save the difference as a JSON Patch (RFC 6902).
- **Convert** between JSON, YAML and CSV, and write TypeScript types. A pasted text does not have to say what it is: YAML and tables are recognised.
- **Schema**: infer a JSON Schema from the data, or check a document against one. Every fault is a sentence that leads to the value and to the rule.
- **JSON Lines**, minify, format, sort keys, escape and unescape.
- Files up to 200 MB, a phone layout of its own, light and dark, 20 languages, and it works offline.

## Privacy

There is no server that receives anything. The site is static HTML, CSS and JavaScript; files are read and written on your device. So that no work is lost, the browser keeps the open document, the one before it (each up to 30 MB) and what is in Compare, Convert and Schema. One switch turns this off and deletes it.

## How it is built

Next.js 16 as a static export, React 19, TypeScript, CodeMirror 6 and `yaml`. Everything else is written for this project or shared by the Loadout apps; there is no component library and no chart library.

- **One index instead of objects.** `scan.ts` reads the text once and writes kind, place, parent, size and byte count of every value into typed arrays. All views work on that index. What is written never goes through a JavaScript number, so `12345678901234567890` and `1.50` survive every edit, sort, comparison and conversion.
- **Every change is a patch on the text.** Typing, the tree, the table and "Mend it" all produce the same small patches, so one undo history covers them all. After a change the selection, the open branches and the zoom find their place in the new text again.
- **On the page or in a worker, with the same answers.** `engine.ts` handles documents of up to 300,000 characters on the spot and hands larger ones to a Web Worker. No view can tell the difference. YAML and CSV have a second worker, so the YAML library is only loaded with the first such file.
- **Texts of any length in the editor.** Above five million characters the editor holds the part around the selected value. Edits there become patches on the whole text.
- **Exact, or said.** A conversion comes back exactly as it was, or a sentence below the result says what another notation has no place for. Tests with thousands of random documents hold it to that.
- **The map** (`treemap.ts`) is a squarified treemap that gives every value the same number of pixels per byte, frames and names included. A name or a value is only written where all of it fits.
- **The fault-tolerant reader** goes on after a mistake, so tree and map show everything up to the fracture, and "Mend it" is a list of patches with a reason each.

| Where | What |
| --- | --- |
| `src/lib/json` | The engine: reading, mending, tree rows, map, table, JSONPath, comparison, schema, notations. No browser needed, tested with vitest. |
| `src/lib` | The open document with its history, the workers, files and preferences |
| `src/components/viewer` | The workspace |
| `src/components/home`, `map`, `editor` | The first page, the map with its lens, the text editor |
| `src/kit` | Shared by all [Loadout](https://deadlymind.com/loadout) apps: launcher, commands, files, drafts, messages, offline use |
| `e2e` | Journeys in a real browser, accessibility checks and pictures |

## Development

Node.js 24 or newer.

```bash
npm install
npm run dev          # http://localhost:3000
npm run check        # lint, types, unit tests and the build
npm run e2e          # browser tests on the built site in out/
```

Useful addresses: `/viewer/?sample=ferry-broken`, `/viewer/?sample=large`, `/viewer/?tab=table`, `/viewer/?tab=diff`.

`npm run build` writes a static site to `out/` that any host can serve from the root of a domain. Set `NEXT_PUBLIC_SITE_URL` to its address at build time; it is used for canonical links, the sitemap and link previews. `scripts/fix-export.mjs` repairs the names of prefetch files when the build runs on Windows, and `scripts/offline.mjs` writes the service worker.

## Limits worth knowing

- Files above 200 MB are refused, and the memory of the device may set a lower limit.
- The tree shows at most 600,000 rows at once.
- Nested names become `address.city` in CSV, so names that contain a dot themselves may not come back the same way. The viewer says so when it happens, and the nesting can be switched off.
- Mending is a best guess at what was meant. Comments are removed, because JSON has none.

// Works around a Next.js static-export bug on Windows.
//
// `next build` with `output: "export"` writes one prefetch file per route segment.
// The browser asks for them by a dotted name, for example
//   /faq/__next.!KG1hcmtldGluZyk.faq.__PAGE__.txt
// but on Windows the export step builds that name from a path with backslashes,
// so the file lands in nested folders instead:
//   out/faq/__next.!KG1hcmtldGluZyk/faq/__PAGE__.txt
// The result is a 404 and a blank page when navigating between pages with <Link>.
//
// This script moves every nested file back to its dotted name. On Linux and
// macOS the export is already correct and the script changes nothing.
import { existsSync } from "node:fs";
import { readdir, rename, rm } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const outDir = join(process.cwd(), "out");

async function filesUnder(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await filesUnder(full)));
    else found.push(full);
  }
  return found;
}

async function fix(dir) {
  let moved = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "_next") continue;
    const full = join(dir, entry.name);
    if (entry.name.startsWith("__next.")) {
      for (const file of await filesUnder(full)) {
        const dotted = relative(full, file).split(sep).join(".");
        await rename(file, join(dir, `${entry.name}.${dotted}`));
        moved++;
      }
      await rm(full, { recursive: true, force: true });
    } else {
      moved += await fix(full);
    }
  }
  return moved;
}

if (existsSync(outDir)) {
  const moved = await fix(outDir);
  if (moved > 0) console.log(`fix-export: renamed ${moved} prefetch file${moved === 1 ? "" : "s"} to the names the router requests`);
}

// Next's static export names each route segment's prefetch payload `__next.<segment path>.txt`, with the
// segment path joined by dots (e.g. `network/__next.network.__PAGE__.txt`). Built on Windows, Next 16 writes
// the segment path as nested folders instead (`network/__next.network/__PAGE__.txt`), so the browser's
// prefetch requests get 404s. This moves any such nested file to the dotted name the browser asks for, so a
// build is the same on every operating system. On Linux and macOS there is nothing to move.
import { readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("../out/", import.meta.url));
let moved = 0;

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(dir, entry.name);
    if (entry.name.startsWith("__next.")) {
      for (const file of filesUnder(path)) {
        const dotted = `${entry.name}.${relative(path, file).split(sep).join(".")}`;
        renameSync(file, join(dir, dotted));
        moved += 1;
      }
      rmSync(path, { recursive: true });
    } else {
      walk(path);
    }
  }
}

if (statSync(out, { throwIfNoEntry: false })?.isDirectory()) walk(out);
if (moved > 0)
  console.log(
    `flatten-segment-prefetch: ${moved} file(s) moved to dotted names in ${dirname(out)}`,
  );

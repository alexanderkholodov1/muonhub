// The version of a build, computed when it is built and never typed by hand (docs/decisions/adr/010).
// A release is a `vX.Y.Z[-beta.N]` tag on main; every other build is named from the last one by
// `git describe`, e.g. `v6.0.0-beta.1-21-g1a2b3c4` (21 commits after v6.0.0-beta.1, at 1a2b3c4).
//   node scripts/build-version.mjs               prints it
//   node scripts/build-version.mjs <file.json>   writes {"version": "..."} to that file
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** `MUONHUB_BUILD_VERSION` when set (a build outside git), else `git describe`, else "unknown". */
export function buildVersion() {
  const set = process.env["MUONHUB_BUILD_VERSION"]?.trim();
  if (set) return set;
  try {
    return execFileSync("git", ["describe", "--tags", "--match", "v[0-9]*", "--always"], {
      cwd: dirname(fileURLToPath(import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

/** The full commit a build comes from (`MUONHUB_BUILD_COMMIT` when set), else "main". Links to the
 * repository's files use it, so a beta links to the documents of its own code. */
export function buildCommit() {
  const set = process.env["MUONHUB_BUILD_COMMIT"]?.trim();
  if (set) return set;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: dirname(fileURLToPath(import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "main";
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = buildVersion();
  const out = process.argv[2];
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, `${JSON.stringify({ version })}\n`);
  } else {
    console.log(version);
  }
}

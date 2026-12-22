#!/usr/bin/env node
/**
 * `muonhub-jobs <silence|usage|integrity|access|purge> [--apply]` (spec 0105). Reads its target from
 * `MUONHUB_PROJECT_ID` and `MUONHUB_DATABASE_URL`, and its identity from Application Default
 * Credentials (Workload Identity Federation in GitHub Actions). Without `--apply` it writes nothing.
 */
import { pathToFileURL } from "node:url";
import { runAccess, runIntegrity, runPurge, runSilence, runUsage } from "./jobs.js";
import { adminStore, connect, monitoringFetch } from "./store.js";

const JOBS = ["silence", "usage", "integrity", "access", "purge"] as const;
type Job = (typeof JOBS)[number];

export function parseArgs(argv: readonly string[]): { job: Job; apply: boolean } {
  const [job, ...rest] = argv;
  if (!JOBS.includes(job as Job)) {
    throw new Error(`usage: muonhub-jobs <${JOBS.join("|")}> [--apply]`);
  }
  for (const a of rest) if (a !== "--apply") throw new Error(`unknown option: ${a}`);
  return { job: job as Job, apply: rest.includes("--apply") };
}

async function main(): Promise<void> {
  const { job, apply } = parseArgs(process.argv.slice(2));
  const projectId = process.env["MUONHUB_PROJECT_ID"];
  const databaseURL = process.env["MUONHUB_DATABASE_URL"];
  if (
    projectId === undefined ||
    projectId === "" ||
    databaseURL === undefined ||
    databaseURL === ""
  ) {
    throw new Error("Set MUONHUB_PROJECT_ID and MUONHUB_DATABASE_URL.");
  }
  const store = adminStore(connect({ projectId, databaseURL }));
  const o = { apply, now: Date.now(), log: (l: string) => void process.stdout.write(`${l}\n`) };
  o.log(`${job} on ${projectId}${apply ? "" : " (dry run: nothing is written)"}`);
  if (job === "silence") await runSilence(store, o);
  else if (job === "integrity") await runIntegrity(store, o);
  else if (job === "access") await runAccess(store, o);
  else if (job === "purge") await runPurge(store, o);
  else await runUsage(store, (p) => monitoringFetch(projectId, p), o);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}

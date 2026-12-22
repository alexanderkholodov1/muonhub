#!/usr/bin/env node
/**
 * `muonhub-jobs <silence|usage|integrity|access|purge> [--apply]` (spec 0105). Reads its target from
 * `MUONHUB_PROJECT_ID` and `MUONHUB_DATABASE_URL`, and its identity from Application Default
 * Credentials (Workload Identity Federation in GitHub Actions). Without `--apply` it writes nothing.
 *
 * `muonhub-jobs backup|check-backup|restore-backup <file>` (spec 0112), on a person's machine only.
 * `backup` takes the public keys from `MUONHUB_BACKUP_RECIPIENTS`; the other two take the private key
 * from `MUONHUB_BACKUP_IDENTITY`, never from the command line.
 */
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { checkBackup, readAll, restoreBackup, writeBackup } from "./backup.js";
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

const FILE_JOBS = ["backup", "check-backup", "restore-backup"] as const;

async function fileJob(job: (typeof FILE_JOBS)[number], file: string | undefined): Promise<void> {
  const say = (l: string): void => void process.stdout.write(`${l}\n`);
  if (file === undefined) throw new Error(`usage: muonhub-jobs ${job} <file>`);
  const need = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === "") throw new Error(`Set ${name}.`);
    return value;
  };
  const show = (counts: Record<string, number>): void => {
    for (const [what, n] of Object.entries(counts)) say(`  ${what}: ${String(n)}`);
  };
  if (job === "check-backup") {
    const r = await checkBackup(file, need("MUONHUB_BACKUP_IDENTITY"));
    say(`whole and readable: ${r.project}, ${new Date(r.at).toISOString()}`);
    show(r.counts);
    return;
  }
  const projectId = need("MUONHUB_PROJECT_ID");
  const app = connect({ projectId, databaseURL: need("MUONHUB_DATABASE_URL") });
  if (job === "backup") {
    const recipients = need("MUONHUB_BACKUP_RECIPIENTS")
      .split(/[\s,]+/)
      .filter(Boolean);
    if (existsSync(file)) throw new Error(`${file} already exists`);
    show(await writeBackup(readAll(app, projectId, Date.now()), recipients, file));
    say(`written: ${file}`);
  } else {
    await restoreBackup(app, file, need("MUONHUB_BACKUP_IDENTITY"));
    say(`restored into ${projectId}`);
  }
}

async function main(): Promise<void> {
  const [first, file] = process.argv.slice(2);
  const wanted = FILE_JOBS.find((j) => j === first);
  if (wanted !== undefined) return fileJob(wanted, file);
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

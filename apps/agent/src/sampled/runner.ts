/**
 * The sampled-stream loop (spec 0097 FR11): reads the source, ingests, uploads through the outbox
 * and applies the raw-sample retention. A source that fails ends the session as `usbLoss`; a
 * source that ends (a finite virtual seismometer) ends it as `stop`.
 */
import type { AgentLineSource } from "../sources/types.js";
import type { IngestReport, SampledIngest } from "./ingest.js";
import type { SampledStore } from "./store.js";
import type { SampledUploader } from "./uploader.js";

export const DEFAULT_RETENTION_DAYS = 30;

export interface SampledRunOptions {
  readonly source: AgentLineSource;
  readonly ingest: SampledIngest;
  readonly store: SampledStore;
  readonly uploader: SampledUploader | null;
  readonly retentionDays?: number;
  readonly flushEveryMs?: number;
  readonly now?: () => number;
  readonly log?: (line: string) => void;
}

export async function runSampled(o: SampledRunOptions): Promise<IngestReport> {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => undefined);
  const flushEvery = o.flushEveryMs ?? 10_000;
  const retentionMs = (o.retentionDays ?? DEFAULT_RETENTION_DAYS) * 86_400_000;
  let lastFlush = now();
  const maintain = async (): Promise<void> => {
    const pruned = o.store.pruneSamples(now() - retentionMs);
    if (pruned > 0)
      log(
        `retention: removed ${pruned} raw sample block(s) older than ${o.retentionDays ?? DEFAULT_RETENTION_DAYS} days`,
      );
    if (o.uploader === null) return;
    try {
      const r = await o.uploader.flushOnce();
      if (r.parked > 0) log(`upload: ${r.parked} item(s) parked for review`);
    } catch (error) {
      log(`upload failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  let rateWarned = false;
  const checkRate = (): void => {
    const warning = rateWarned ? null : o.ingest.rateWarning();
    if (warning === null) return;
    rateWarned = true;
    log(warning);
  };
  let reason: "stop" | "usbLoss" = "stop";
  try {
    for await (const chunk of o.source) {
      o.ingest.push(chunk.bytes, chunk.hostReceivedAtMs);
      checkRate();
      if (now() - lastFlush >= flushEvery) {
        lastFlush = now();
        await maintain();
      }
    }
  } catch (error) {
    reason = "usbLoss";
    log(`source failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await o.source.close();
  }
  const report = o.ingest.finish(reason);
  await maintain();
  log(
    `session ended (${reason}): ${report.minutes} complete minute(s), ${report.discarded} discarded, ${report.gaps} gap(s), ${report.events} event(s)`,
  );
  return report;
}

/**
 * The sampled-stream loop (spec 0097 FR11): reads the source, ingests, uploads through the outbox
 * and applies the raw-sample retention. A source that fails ends the session as `usbLoss`; a
 * source that ends (a finite virtual seismometer) or an order to stop ends it as `stop`. Uploads
 * run beside the reading and never hold it: samples not read in time would be lost.
 */
import type { AgentLineSource } from "../sources/types.js";
import type { IngestReport, SampledIngest } from "./ingest.js";
import type { SampledStore } from "./store.js";
import type { SampledUploader } from "./uploader.js";

export const DEFAULT_RETENTION_DAYS = 30;
/** How long an order to stop waits for the last upload; what is left goes at the next start. */
const STOP_UPLOAD_MS = 5000;

export interface SampledRunOptions {
  readonly source: AgentLineSource;
  readonly ingest: SampledIngest;
  readonly store: SampledStore;
  readonly uploader: SampledUploader | null;
  readonly retentionDays?: number;
  readonly flushEveryMs?: number;
  readonly now?: () => number;
  readonly log?: (line: string) => void;
  /** Aborted to stop: the source is closed and the session ends normally. */
  readonly signal?: AbortSignal;
}

export async function runSampled(o: SampledRunOptions): Promise<IngestReport> {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => undefined);
  const flushEvery = o.flushEveryMs ?? 10_000;
  const retentionMs = (o.retentionDays ?? DEFAULT_RETENTION_DAYS) * 86_400_000;
  let lastFlush = now();
  let uploading: Promise<void> | null = null;
  const prune = (): void => {
    const pruned = o.store.pruneSamples(now() - retentionMs);
    if (pruned > 0)
      log(
        `retention: removed ${pruned} raw sample block(s) older than ${o.retentionDays ?? DEFAULT_RETENTION_DAYS} days`,
      );
  };
  const upload = async (): Promise<void> => {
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
  const stop = (): void => {
    void o.source.close().catch(() => undefined);
  };
  o.signal?.addEventListener("abort", stop, { once: true });
  if (o.signal?.aborted === true) stop();
  try {
    for await (const chunk of o.source) {
      o.ingest.push(chunk.bytes, chunk.hostReceivedAtMs);
      checkRate();
      if (now() - lastFlush >= flushEvery) {
        lastFlush = now();
        prune();
        uploading ??= upload().finally(() => {
          uploading = null;
        });
      }
    }
  } catch (error) {
    reason = "usbLoss";
    log(`source failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    o.signal?.removeEventListener("abort", stop);
    await o.source.close();
  }
  const report = o.ingest.finish(reason);
  prune();
  const last = (async () => {
    await uploading;
    await upload();
  })();
  await (o.signal?.aborted === true
    ? Promise.race([last, new Promise((r) => setTimeout(r, STOP_UPLOAD_MS).unref())])
    : last);
  log(
    `session ended (${reason}): ${report.minutes} complete minute(s), ${report.discarded} discarded, ${report.gaps} gap(s), ${report.events} event(s)`,
  );
  return report;
}

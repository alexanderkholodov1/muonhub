/**
 * Closes the sampled sessions a crash or a power cut left open (spec 0097 FR11, as spec 0087 FR7c
 * does for event streams), so none stays "recording" for ever. The minutes that were only in memory
 * are counted as discarded; their samples stay in the local store.
 */
import type { v2 } from "@muonhub/shared";
import type { SampledSessionRow, SampledStore } from "./store.js";

const MINUTE_MS = 60_000;
const minuteOf = (ts: number): number => Math.floor(ts / MINUTE_MS) * MINUTE_MS;

/** Counters of a sampled session as the cloud session holds them. */
export function sampledCloudCounters(c: SampledSessionRow["counters"]): v2.SessionCounters {
  return {
    completeMinutes: c.completeMinutes,
    discardedPartialMinutes: c.discardedMinutes,
    quarantinedLines: c.malformedLines,
    eventIdGaps: 0,
  };
}

/** Returns the ids of the sessions it closed. Run it before a new session opens. */
export function recoverSampledSessions(store: SampledStore, bootTimeMs: number): string[] {
  return store.openSessions().map((session) => {
    const own = store.minutes(session.streamId).filter((m) => m.sessionId === session.id);
    const known = new Set([
      ...own.map((m) => m.ts),
      ...store.discards(session.id).map((d) => d.ts),
    ]);
    const lost = new Set<number>();
    let lastTs: number | null = null;
    for (const span of store.blockSpans(session.id, -1e300)) {
      lastTs = Math.max(lastTs ?? span.endTs, span.endTs);
      for (let ts = minuteOf(span.startTs); ts <= span.endTs; ts += MINUTE_MS)
        if (!known.has(ts)) lost.add(ts);
    }
    const closed: SampledSessionRow = {
      ...session,
      endedAt: Math.max(session.startedAt, Math.round(lastTs ?? session.startedAt)),
      endReason: lastTs !== null && lastTs < bootTimeMs ? "powerLoss" : "unknown",
      counters: {
        ...session.counters,
        completeMinutes: own.length,
        discardedMinutes: session.counters.discardedMinutes + lost.size,
      },
    };
    store.transaction(() => {
      store.upsertSession(closed);
      store.enqueue(
        session.streamId,
        "session-end",
        session.id,
        session.id,
        JSON.stringify({
          endedAt: closed.endedAt,
          endReason: closed.endReason,
          counters: sampledCloudCounters(closed.counters),
        }),
      );
    });
    return session.id;
  });
}

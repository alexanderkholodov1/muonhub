/**
 * One profile of a v5 database export (Firebase console, "Export JSON") into the import's local
 * store (spec 0111). v5's minutes are copied as they are; the uploader then sends them like any
 * other import. Emails, uids and names of people in the export are never read into the store.
 */
import { createHash } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { v2 } from "@muonhub/shared";
import { enqueueHourSummary, hourStartOf } from "../aggregation/summary.js";
import { zeroCounters } from "../session/pipeline.js";
import type { LocalStore, SessionRow } from "../store/types.js";
import { ImportError } from "./formats.js";
import { openText, type StageReport } from "./importer.js";
import { walkJson, type JsonFrame } from "./json-walk.js";

const MINUTE_MS = 60_000;
/** A minute with its key in the Realtime Database, rounded up; for the projected space only. */
export const MINUTE_BYTES = 260;

interface V5Session {
  key: string;
  startTime: number | null;
  completed: boolean;
  minutes: Map<string, unknown>;
}

export interface V5Report extends StageReport {
  profile: string;
  v5Minutes: number;
  liveSessions: number;
  uploadedSessions: number;
  /** Same minute in two sessions: with the same count, or with different ones. */
  repeatedSame: number;
  repeatedDifferent: number;
  outsideRange: number;
  /** Minutes refused, and values left out of kept minutes, by reason. */
  refused: Record<string, number>;
  dropped: Record<string, number>;
}

async function* textOf(file: string): AsyncIterable<string> {
  const decoder = new StringDecoder("utf8");
  for await (const chunk of openText(file)) yield decoder.write(chunk as Buffer);
  yield decoder.end();
}

async function walk(
  file: string,
  want: (path: readonly JsonFrame[]) => boolean,
  onValue: (path: readonly JsonFrame[], value: unknown) => void,
): Promise<void> {
  try {
    await walkJson(textOf(file), want, onValue);
  } catch (e) {
    if (e instanceof SyntaxError) throw new ImportError(`the export is not valid: ${e.message}`);
    throw e;
  }
}

const inSessions = (p: readonly JsonFrame[]): boolean =>
  p[0]?.key === "profiles" && p[2]?.key === "sessions";

/** Every profile with recordings, and how many minutes each has. */
export async function listV5Profiles(file: string): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  await walk(
    file,
    (p) => {
      if (p.length === 6 && inSessions(p) && p[4]?.key === "minutes") {
        const name = p[1]?.key ?? "";
        found.set(name, (found.get(name) ?? 0) + 1);
      }
      return false;
    },
    () => undefined,
  );
  return found;
}

export interface StageV5Options {
  file: string;
  fileSha256: string;
  profile: string;
  /** Only minutes in [from, until): splits a long history, or stops where v6 began recording. */
  from?: number;
  until?: number;
  store: LocalStore;
  deviceType: v2.DeviceType;
  streamId: string;
  agentVersion: string;
}

/** What v5 let know of a session: it never counted unreadable lines nor gaps in the event ids. */
const counted = (completeMinutes: number, discardedPartialMinutes: number): v2.SessionCounters => ({
  completeMinutes,
  discardedPartialMinutes,
});

/** The same session of the same profile gets the same id from any later export. */
export function v5SessionId(profile: string, key: string, firstMinute: number): string {
  const hash = createHash("sha256").update(JSON.stringify([profile, key, firstMinute]));
  return `v5${hash.digest("hex").slice(0, 30)}`;
}

async function readProfile(file: string, profile: string): Promise<V5Session[]> {
  const sessions = new Map<string, V5Session>();
  await walk(
    file,
    (p) =>
      inSessions(p) &&
      p[1]?.key === profile &&
      ((p.length === 6 && p[4]?.key === "minutes") ||
        (p.length === 5 && (p[4]?.key === "startTime" || p[4]?.key === "status"))),
    (p, value) => {
      const key = p[3]?.key ?? "";
      let s = sessions.get(key);
      if (s === undefined) {
        s = { key, startTime: null, completed: false, minutes: new Map() };
        sessions.set(key, s);
      }
      if (p.length === 6) s.minutes.set(p[5]?.key ?? "", value);
      else if (p[4]?.key === "status") s.completed = value === "completed";
      else if (typeof value === "number") s.startTime = value;
    },
  );
  return [...sessions.values()];
}

export async function stageV5(o: StageV5Options): Promise<V5Report> {
  const all = await readProfile(o.file, o.profile);
  const live = (s: V5Session): boolean => v2.v5SessionStartMs(s.key) !== null;
  // Which copy of a repeated minute stays is decided here, not by the order of the file: a live
  // recording (timed by the computer's clock) before an uploaded file, then by session key.
  all.sort((a, b) => Number(live(b)) - Number(live(a)) || (a.key < b.key ? -1 : 1));

  const refused: Record<string, number> = {};
  const dropped: Record<string, number> = {};
  const add = (into: Record<string, number>, what: string): void => {
    into[what] = (into[what] ?? 0) + 1;
  };
  const coincidences = o.deviceType.parser.fields.some((f) => f.quantity === "coincidenceFlag");
  const taken = new Map<number, number>();
  let v5Minutes = 0;
  let outsideRange = 0;
  let repeatedSame = 0;
  let repeatedDifferent = 0;
  let discarded = 0;
  let sessions = 0;
  let liveSessions = 0;
  let firstTs: number | null = null;
  let lastTs: number | null = null;
  let firstSession: { id: string; startedAt: number } | undefined;

  for (const s of all) {
    const records: v2.MinuteRecord[] = [];
    const isLive = live(s);
    let edges = 0;
    v5Minutes += s.minutes.size;
    for (const [key, raw] of [...s.minutes].sort(([a], [b]) => Number(a) - Number(b))) {
      const mapped = v2.mapV5Minute(key, raw, "pending", { coincidences: coincidences && isLive });
      if (!mapped.ok) {
        add(refused, mapped.reason);
        continue;
      }
      const ts = mapped.record.ts;
      if (ts < (o.from ?? 0) || ts >= (o.until ?? Infinity)) {
        outsideRange += 1;
        continue;
      }
      // v5 kept the incomplete minutes of an uploaded file; they are the ones next to a gap.
      if (
        !isLive &&
        !(s.minutes.has(String(Number(key) - 60)) && s.minutes.has(String(Number(key) + 60)))
      ) {
        edges += 1;
        continue;
      }
      const before = taken.get(ts);
      if (before !== undefined) {
        if (before === mapped.record.n) repeatedSame += 1;
        else repeatedDifferent += 1;
        continue;
      }
      taken.set(ts, mapped.record.n);
      for (const what of mapped.dropped) add(dropped, what);
      // v5 counted every event of an uploaded file as a coincidence, whatever its flag said.
      if (coincidences && !isLive) add(dropped, "coincidences of an uploaded file");
      records.push(mapped.record);
    }
    discarded += edges;
    const first = records[0]?.ts;
    const last = records.at(-1)?.ts;
    if (first === undefined || last === undefined) continue;
    sessions += 1;
    if (isLive) liveSessions += 1;
    firstTs = Math.min(firstTs ?? first, first);
    lastTs = Math.max(lastTs ?? last, last);
    // v5 began at the click and kept from the next whole minute; an earlier time is not credible.
    const clicked = isLive ? v2.v5SessionStartMs(s.key) : null;
    const startedAt =
      clicked !== null && clicked <= first && first - clicked < 2 * MINUTE_MS ? clicked : first;
    const row: SessionRow = {
      id: v5SessionId(o.profile, s.key, first),
      streamId: o.streamId,
      startedAt,
      endedAt: last + MINUTE_MS,
      endReason: s.completed ? "stop" : "unknown",
      agentVersion: o.agentVersion,
      deviceTypeId: o.deviceType.id,
      deviceTypeVersion: o.deviceType.version,
      calibrationVersion: null,
      timeProvenance: { source: "none", offsetMs: 0, measuredAt: startedAt },
      synthetic: false,
      counters: {
        ...zeroCounters(0),
        completeMinutes: records.length,
        discardedPartialMinutes: edges,
      },
      lastRawTs: null,
    };
    if (firstSession === undefined || startedAt < firstSession.startedAt)
      firstSession = { id: row.id, startedAt };
    o.store.transaction(() => {
      o.store.upsertSession(row);
    });
    const document: v2.Session = v2.SessionSchema.parse({
      schemaVersion: 2,
      id: row.id,
      streamId: row.streamId,
      startedAt,
      agentVersion: row.agentVersion,
      deviceTypeVersion: row.deviceTypeVersion,
      timeProvenance: row.timeProvenance,
      counters: counted(0, 0),
      importOrigin: {
        format: "v5-export",
        fileSha256: o.fileSha256,
        // An uploaded file's time came from its header, its name or the day it was uploaded, and
        // v5 did not record which.
        anchor: isLive ? "line" : "unknown",
      },
    });
    o.store.enqueue({
      streamId: o.streamId,
      kind: "session-start",
      ts: startedAt,
      sessionId: row.id,
      payload: JSON.stringify(document),
    });
    for (const r of records) {
      const record = { ...r, sessionId: row.id };
      o.store.commitMinute(
        {
          streamId: o.streamId,
          ts: r.ts,
          sessionId: row.id,
          record,
          aux: {
            ...(r.pressureHpa === undefined
              ? {}
              : { pressureSum: r.pressureHpa, pressureCount: 1 }),
            ...(r.temperatureC === undefined
              ? {}
              : { temperatureSum: r.temperatureC, temperatureCount: 1 }),
          },
        },
        {
          streamId: o.streamId,
          kind: "minute",
          ts: r.ts,
          sessionId: row.id,
          payload: JSON.stringify(record),
        },
      );
    }
    o.store.enqueue({
      streamId: o.streamId,
      kind: "session-end",
      ts: startedAt,
      sessionId: row.id,
      payload: JSON.stringify({
        endedAt: row.endedAt,
        endReason: row.endReason,
        counters: counted(records.length, edges),
      }),
    });
  }
  const hours = new Set([...taken.keys()].map(hourStartOf));
  for (const h of hours) enqueueHourSummary(o.store, o.streamId, o.deviceType, h, null);
  return {
    format: "v5-export",
    anchor: "line",
    dataLines: v5Minutes,
    parsedLines: v5Minutes - Object.values(refused).reduce((a, b) => a + b, 0),
    untimedLines: 0,
    firstTs,
    lastTs: lastTs === null ? null : lastTs + MINUTE_MS,
    sessions,
    minutes: taken.size,
    discardedPartialMinutes: discarded,
    hours: hours.size,
    firestoreWrites: 1 + 3 * sessions + hours.size,
    ...(firstSession === undefined ? {} : { firstSession: firstSession.id }),
    profile: o.profile,
    v5Minutes,
    liveSessions,
    uploadedSessions: sessions - liveSessions,
    repeatedSame,
    repeatedDifferent,
    outsideRange,
    refused,
    dropped,
  };
}

export function describeV5(r: V5Report): string[] {
  const iso = (ts: number | null): string => (ts === null ? "-" : new Date(ts).toISOString());
  const list = (counts: Record<string, number>): string =>
    Object.entries(counts)
      .map(([what, n]) => `${what} ${String(n)}`)
      .join(", ") || "none";
  return [
    `v5 profile: ${r.profile}`,
    `minutes in the export: ${String(r.v5Minutes)}; to import: ${String(r.minutes)}`,
    `left out: ${String(r.discardedPartialMinutes)} next to a gap in uploaded files, ${String(r.repeatedSame + r.repeatedDifferent)} repeated (${String(r.repeatedDifferent)} with a different count), ${String(r.outsideRange)} outside --from/--until`,
    `refused: ${list(r.refused)}`,
    `values left out of kept minutes: ${list(r.dropped)}`,
    `span: ${iso(r.firstTs)} → ${iso(r.lastTs)}`,
    `sessions: ${String(r.liveSessions)} recorded live, ${String(r.uploadedSessions)} from uploaded files (their clock is unknown)`,
    `upload cost: about ${String(r.firestoreWrites)} Firestore writes and ${((r.minutes * MINUTE_BYTES) / 1e6).toFixed(1)} MB in the Realtime Database`,
  ];
}

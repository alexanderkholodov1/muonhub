/**
 * v5 → v6 minute mapping (docs/architecture/DATA-MODEL.md §7). A v5 minute is already an aggregate:
 * it is copied, never recomputed. v5's dead-time average cannot become a live-time counter, so every
 * minute is labelled `liveSource: "nominal"` (uncorrected).
 */
import { z } from "zod";
import { MinuteRecordSchema, type MinuteRecord } from "./records.js";

const finite = z.number().finite();

export const V5MinuteSchema = z.looseObject({
  ec: z.number().int().nonnegative(),
  cc: finite.nullish(),
  sm: finite.nullish(),
  sn: finite.nullish(),
  sx: finite.nullish(),
  tp: finite.nullish(),
  pr: finite.nullish(),
});

export type V5Dropped = "temperature" | "pressure" | "coincidences";
export type V5MinuteResult =
  | {
      readonly ok: true;
      readonly record: MinuteRecord;
      /** Values that were present but not credible; the count of the minute is kept without them. */
      readonly dropped: readonly V5Dropped[];
    }
  | { readonly ok: false; readonly reason: string };

/** `key` is the v5 minute key: epoch seconds of the minute start. */
export function mapV5Minute(
  key: string,
  raw: unknown,
  sessionId: string,
  options: { coincidences: boolean } = { coincidences: false },
): V5MinuteResult {
  if (!/^\d{9,11}$/.test(key)) return { ok: false, reason: "key is not epoch seconds" };
  const ts = Number(key) * 1000;
  if (ts % 60_000 !== 0) return { ok: false, reason: "not a minute start" };
  const parsed = V5MinuteSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "unreadable v5 minute" };
  const m = parsed.data;
  const dropped: V5Dropped[] = [];
  const extra: Record<string, unknown> = {};
  if (m.ec > 0) {
    // A v6 minute with events always has its amplitude, so one without it is refused whole.
    if (m.sm == null || m.sn == null || m.sx == null) return { ok: false, reason: "no amplitude" };
    // v5 wrote 0 for a value it could not read.
    if (m.sm === 0 && m.sn === 0 && m.sx === 0) return { ok: false, reason: "no amplitude" };
    // v5 rounded the mean to 0.1 mV but, in one of its two loaders, not the minimum and maximum: a
    // mean outside them by no more than that rounding is brought back to the nearest of the two.
    const mean = Math.min(Math.max(m.sm, m.sn), m.sx);
    if (m.sn > m.sx || Math.abs(mean - m.sm) > 0.0501)
      return { ok: false, reason: "amplitude mean outside its range" };
    extra["amplitude"] = { mean, min: m.sn, max: m.sx, unit: "mV" };
  }
  if (m.tp != null) {
    // Exactly 0 is also what v5 wrote for a value it could not read.
    if (m.tp !== 0 && m.tp >= -60 && m.tp <= 100) extra["temperatureC"] = m.tp;
    else dropped.push("temperature");
  }
  if (m.pr != null) {
    if (m.pr > 0 && m.pr <= 110_000) extra["pressureHpa"] = m.pr / 100;
    else dropped.push("pressure");
  }
  if (options.coincidences && m.cc != null) {
    if (Number.isInteger(m.cc) && m.cc >= 0 && m.cc <= m.ec) extra["coincidences"] = m.cc;
    else dropped.push("coincidences");
  }
  const result = MinuteRecordSchema.safeParse({
    schemaVersion: 2,
    ts,
    sessionId,
    n: m.ec,
    liveSource: "nominal",
    ...extra,
  });
  return result.success
    ? { ok: true, record: result.data, dropped }
    : { ok: false, reason: result.error.issues[0]?.message ?? "invalid v6 minute" };
}

/** A live v5 session's key is `session_<epoch ms>`; uploads have other forms and give null. */
export function v5SessionStartMs(key: string): number | null {
  const match = /^session_(\d{13})$/.exec(key);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/**
 * Recompute-and-compare (spec 0097 FR3, M5 validation): features stored in the cloud are checked
 * against features recomputed from the local samples with the same recipe.
 */
import type { ChannelMinuteFeatures, MinuteFeatures } from "./features.js";
import { SEISMIC_FEATURE_RECIPE, withinTolerance, type FeatureRecipe } from "./recipe.js";

export interface FeatureMismatch {
  readonly ts: number;
  readonly channel: number | null;
  readonly field: string;
  readonly stored: number | boolean | null;
  readonly recomputed: number | boolean | null;
}

const FIELDS = ["samples", "mean", "rms", "peak", "min", "max", "bandRms", "triggers"] as const;

export interface VerificationReport {
  readonly compared: number;
  /** Minutes stored but not recomputed (or the reverse). */
  readonly missingRecomputed: number[];
  readonly missingStored: number[];
  readonly mismatches: FeatureMismatch[];
  readonly ok: boolean;
}

function channelMismatches(
  ts: number,
  a: ChannelMinuteFeatures,
  b: ChannelMinuteFeatures,
  recipe: FeatureRecipe,
): FeatureMismatch[] {
  const out: FeatureMismatch[] = [];
  if (a.warmup !== b.warmup) {
    out.push({ ts, channel: a.channel, field: "warmup", stored: a.warmup, recomputed: b.warmup });
  }
  for (const f of FIELDS) {
    const x = a[f];
    const y = b[f];
    if (x === undefined && y === undefined) continue;
    if (x === undefined || y === undefined || !withinTolerance(x, y, recipe)) {
      out.push({ ts, channel: a.channel, field: f, stored: x ?? null, recomputed: y ?? null });
    }
  }
  return out;
}

/** Compares stored minutes with recomputed ones, minute by minute and channel by channel. */
export function verifyFeatures(
  stored: readonly MinuteFeatures[],
  recomputed: readonly MinuteFeatures[],
  recipe: FeatureRecipe = SEISMIC_FEATURE_RECIPE,
): VerificationReport {
  const byTs = new Map(recomputed.map((m) => [m.ts, m]));
  const storedTs = new Set(stored.map((m) => m.ts));
  const mismatches: FeatureMismatch[] = [];
  const missingRecomputed: number[] = [];
  let compared = 0;
  for (const s of stored) {
    const r = byTs.get(s.ts);
    if (r === undefined) {
      missingRecomputed.push(s.ts);
      continue;
    }
    compared += 1;
    for (const ch of s.channels) {
      const other = r.channels.find((c) => c.channel === ch.channel);
      if (other === undefined) {
        mismatches.push({
          ts: s.ts,
          channel: ch.channel,
          field: "channel",
          stored: ch.channel,
          recomputed: null,
        });
      } else {
        mismatches.push(...channelMismatches(s.ts, ch, other, recipe));
      }
    }
  }
  const missingStored = recomputed.filter((m) => !storedTs.has(m.ts)).map((m) => m.ts);
  return {
    compared,
    missingRecomputed,
    missingStored,
    mismatches,
    ok:
      compared > 0 &&
      mismatches.length === 0 &&
      missingRecomputed.length === 0 &&
      missingStored.length === 0,
  };
}

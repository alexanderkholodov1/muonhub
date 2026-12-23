/**
 * Recipes applied on read (spec 0095 FR9; ADR-006). Pure: stored minutes (and, when present, hourly
 * histograms and calibrations) in, a derived series out, with what was applied, what was not and
 * why, and its provenance. Nothing stored is changed.
 *
 * Steps (declarative, see `v2.RecipeStep`):
 * - `timeWindow` narrows the range;
 * - `calibration` chooses, per cell, the calibration valid at its time (highest validFrom ≤ t) or
 *   a fixed version;
 * - `amplitudeThreshold` keeps events at or above a threshold. Per-minute records hold no
 *   event amplitudes, so it is applied only on hourly histograms (threshold snapped UP to a bin
 *   edge; saturated events kept), and only when the bins are whole hours; otherwise, and when its
 *   unit is not the histogram's or it lies above the last edge, it is reported as not applied,
 *   never approximated;
 * - `deadTime` divides by the measured live time (else the nominal time: `uncorrected`); the
 *   result is a `rate` only when every point was corrected;
 * - `pressure` multiplies each cell's counts by exp(−(β/100)(P − P₀)); a cell without pressure or
 *   without β/P₀ is excluded from that view (absent, never 0) and counted. σ_β, when known, moves
 *   all the cells of a bin together, so it is added per bin and not averaged down;
 * - `bin` aggregates to bins of N minutes counted from the start of the input's range, whatever the
 *   time window, so that two views of one range share their bins.
 */
import type { v2 } from "@muonhub/shared";
import type { AmplitudeUnit } from "./spectrum.js";
import { PHYSICS_VERSION, provenance, type Provenance } from "./provenance.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const CALIBRATION_THRESHOLD = "noiseThreshold";

export interface RecipeMinute {
  readonly ts: number;
  readonly n: number;
  readonly liveMs?: number | undefined;
  readonly pressureHpa?: number | undefined;
}

export interface RecipeHour {
  readonly hourStart: number;
  readonly completeMinutes: number;
  readonly n: number;
  readonly liveMs?: number | undefined;
  readonly pressureHpa?: number | undefined;
  readonly histogram?: readonly number[] | undefined;
  readonly saturated?: number | undefined;
}

export interface RecipeCalibration {
  readonly version: number;
  readonly validFrom: number;
  readonly parameters: Readonly<
    Record<
      string,
      { readonly value: number; readonly unit: string; readonly uncertainty?: number | undefined }
    >
  >;
}

export interface RecipeInput {
  readonly fromTs: number;
  readonly toTs: number;
  readonly minutes: readonly RecipeMinute[];
  readonly hours?: readonly RecipeHour[];
  /** Fixed histogram edges of the device type (n + 1 edges for n bins). */
  readonly histogramEdges?: readonly number[];
  /** Unit of those edges; a threshold in another unit is not applied. */
  readonly histogramUnit?: AmplitudeUnit;
  readonly calibrations?: readonly RecipeCalibration[];
}

export interface DerivedPoint {
  readonly start: number;
  /** Raw counts kept in the bin (before any pressure factor). */
  readonly counts: number;
  /** Rate (s⁻¹) after the recipe. */
  readonly value: number;
  readonly sigma: number;
  readonly liveS: number;
  /** Recorded time (s) behind the bin: its complete minutes · 60. */
  readonly nominalS: number;
  /** Cells (minutes or hours) in the bin. */
  readonly cells: number;
  readonly uncorrected: boolean;
}

export interface NotApplied {
  readonly step: v2.RecipeStep["kind"];
  readonly reason:
    | "needs-event-data"
    | "missing-calibration"
    | "missing-parameter"
    | "missing-live-time"
    | "missing-pressure"
    | "unit-mismatch"
    | "out-of-range";
}

export interface RecipeResult {
  readonly points: readonly DerivedPoint[];
  readonly binMs: number;
  readonly quantity: "rate" | "uncorrectedRate";
  readonly unit: "s⁻¹";
  /** Source cells: per-minute records or hourly summaries. */
  readonly cellKind: "minute" | "hour";
  readonly applied: readonly v2.RecipeStep["kind"][];
  readonly notApplied: readonly NotApplied[];
  /** Cells left out because pressure or β/P₀ were missing for the pressure step. */
  readonly excludedCells: number;
  /** Threshold actually applied (snapped to a histogram edge). */
  readonly effectiveThreshold?: number;
  /** Calibration versions used, ascending. */
  readonly calibrationVersions: readonly number[];
  readonly provenance: Provenance;
}

interface Cell {
  readonly ts: number;
  readonly nominalMs: number;
  readonly n: number;
  readonly liveMs?: number | undefined;
  readonly pressureHpa?: number | undefined;
  readonly histogram?: readonly number[] | undefined;
  readonly saturated?: number | undefined;
}

function calibrationAt(
  cals: readonly RecipeCalibration[],
  step: Extract<v2.RecipeStep, { kind: "calibration" }> | undefined,
  ts: number,
): RecipeCalibration | undefined {
  if (step === undefined || cals.length === 0) return undefined;
  if (step.mode === "fixed") return cals.find((c) => c.version === step.version);
  let best: RecipeCalibration | undefined;
  for (const c of cals) {
    if (c.validFrom > ts) continue;
    if (
      best === undefined ||
      c.validFrom > best.validFrom ||
      (c.validFrom === best.validFrom && c.version > best.version)
    ) {
      best = c;
    }
  }
  return best;
}

/** Smallest histogram edge ≥ threshold (index), or undefined above the last edge. */
function snapUp(edges: readonly number[], threshold: number): number | undefined {
  for (let i = 0; i < edges.length - 1; i++) if ((edges[i] as number) >= threshold) return i;
  return undefined;
}

export function applyRecipe(input: RecipeInput, steps: readonly v2.RecipeStep[]): RecipeResult {
  const find = <K extends v2.RecipeStep["kind"]>(
    kind: K,
  ): Extract<v2.RecipeStep, { kind: K }> | undefined =>
    steps.find((s): s is Extract<v2.RecipeStep, { kind: K }> => s.kind === kind);
  const window = find("timeWindow");
  const fromTs = Math.max(input.fromTs, window?.fromTs ?? -Infinity);
  const toTs = Math.min(input.toTs, window?.toTs ?? Infinity);
  const calStep = find("calibration");
  const threshold = find("amplitudeThreshold");
  const dead = find("deadTime");
  const pressure = find("pressure");
  const binStep = find("bin");
  const cals = input.calibrations ?? [];
  const applied: v2.RecipeStep["kind"][] = [];
  const notApplied: NotApplied[] = [];
  if (window !== undefined) applied.push("timeWindow");

  // Source cells: minutes, or hours when an amplitude threshold can be applied on histograms.
  const binMinutes = binStep?.minutes ?? 1;
  const edges = input.histogramEdges;
  /** Why a threshold cannot be used on these histograms. */
  const refused = (value: number, unit: string | undefined): NotApplied["reason"] | undefined =>
    unit !== undefined && input.histogramUnit !== undefined && unit !== input.histogramUnit
      ? "unit-mismatch"
      : edges === undefined || snapUp(edges, value) === undefined
        ? "out-of-range"
        : undefined;
  const thresholdRefused =
    threshold?.source !== "value" || edges === undefined
      ? undefined
      : threshold.value === undefined
        ? "missing-parameter"
        : refused(threshold.value, threshold.unit);
  const canThreshold =
    threshold !== undefined &&
    thresholdRefused === undefined &&
    edges !== undefined &&
    edges.length >= 2 &&
    input.hours !== undefined &&
    binMinutes % 60 === 0 &&
    input.hours.some((h) => h.histogram !== undefined);
  let cells: Cell[];
  let cellKind: "minute" | "hour";
  if (canThreshold) {
    cellKind = "hour";
    cells = (input.hours ?? [])
      .filter(
        (h) => h.hourStart >= fromTs && h.hourStart + HOUR_MS <= toTs && h.completeMinutes > 0,
      )
      .map((h) => ({
        ts: h.hourStart,
        nominalMs: h.completeMinutes * MINUTE_MS,
        n: h.n,
        ...(h.liveMs === undefined ? {} : { liveMs: h.liveMs }),
        ...(h.pressureHpa === undefined ? {} : { pressureHpa: h.pressureHpa }),
        ...(h.histogram === undefined ? {} : { histogram: h.histogram }),
        ...(h.saturated === undefined ? {} : { saturated: h.saturated }),
      }));
  } else {
    cellKind = "minute";
    const seen = new Set<number>();
    cells = [];
    for (const m of input.minutes) {
      if (m.ts < fromTs || m.ts >= toTs || seen.has(m.ts)) continue;
      seen.add(m.ts);
      cells.push({
        ts: m.ts,
        nominalMs: MINUTE_MS,
        n: m.n,
        ...(m.liveMs === undefined ? {} : { liveMs: m.liveMs }),
        ...(m.pressureHpa === undefined ? {} : { pressureHpa: m.pressureHpa }),
      });
    }
    if (threshold !== undefined) {
      notApplied.push({
        step: "amplitudeThreshold",
        reason: thresholdRefused ?? "needs-event-data",
      });
    }
  }
  cells.sort((a, b) => a.ts - b.ts);

  const usedVersions = new Set<number>();
  let effectiveThreshold: number | undefined;
  let thresholdFailed: NotApplied["reason"] | undefined;
  let pressureMissing = false;
  let pressureUsed = false;
  let withoutPressure = false;
  let withLive = 0;
  let withoutLive = 0;
  let excluded = 0;
  const binMs = binMinutes * MINUTE_MS;
  const bins = new Map<
    number,
    {
      counts: number;
      weighted: number;
      var: number;
      /** Change of `weighted` when β moves by σ_β: common to every cell. */
      common: number;
      liveS: number;
      nominalS: number;
      cells: number;
      unc: boolean;
    }
  >();
  for (const c of cells) {
    const cal = calibrationAt(cals, calStep, c.ts);
    if (cal !== undefined) usedVersions.add(cal.version);
    let n = c.n;
    if (canThreshold && threshold !== undefined) {
      const stored = cal?.parameters[CALIBRATION_THRESHOLD];
      const t = threshold.source === "value" ? threshold.value : stored?.value;
      const why =
        t === undefined
          ? "missing-parameter"
          : threshold.source === "value"
            ? undefined
            : refused(t, stored?.unit);
      if (t === undefined || why !== undefined) {
        thresholdFailed = why;
        excluded++;
        continue;
      }
      if (c.histogram === undefined) {
        excluded++;
        continue;
      }
      const from = snapUp(edges as readonly number[], t) as number;
      effectiveThreshold = (edges as readonly number[])[from];
      let kept = c.saturated ?? 0;
      for (let i = from; i < c.histogram.length; i++) kept += c.histogram[i] as number;
      n = kept;
    }
    let factor = 1;
    let common = 0;
    if (pressure?.enabled === true) {
      const beta =
        pressure.source === "fixed"
          ? pressure.betaPercentPerHpa
          : cal?.parameters["betaPercentPerHpa"]?.value;
      const p0 = pressure.source === "fixed" ? pressure.p0Hpa : cal?.parameters["p0Hpa"]?.value;
      if (beta === undefined || p0 === undefined || c.pressureHpa === undefined) {
        if (beta === undefined || p0 === undefined) pressureMissing = true;
        else withoutPressure = true;
        excluded++;
        continue;
      }
      const dp = c.pressureHpa - p0;
      factor = Math.exp(-(beta / 100) * dp);
      const sigmaBeta =
        pressure.source === "fixed" ? 0 : (cal?.parameters["betaPercentPerHpa"]?.uncertainty ?? 0);
      common = n * factor * (sigmaBeta / 100) * dp;
      pressureUsed = true;
    }
    const corrected = dead?.enabled === true && c.liveMs !== undefined;
    const liveS = (corrected ? (c.liveMs as number) : c.nominalMs) / 1000;
    if (corrected) withLive++;
    else withoutLive++;
    const start = input.fromTs + Math.floor((c.ts - input.fromTs) / binMs) * binMs;
    const b = bins.get(start) ?? {
      counts: 0,
      weighted: 0,
      var: 0,
      common: 0,
      liveS: 0,
      nominalS: 0,
      cells: 0,
      unc: false,
    };
    b.counts += n;
    b.weighted += n * factor;
    b.var += n * factor * factor;
    b.common += common;
    b.liveS += liveS;
    b.nominalS += c.nominalMs / 1000;
    b.cells++;
    b.unc ||= !corrected;
    bins.set(start, b);
  }

  if (calStep !== undefined) {
    if (cals.length === 0 || usedVersions.size === 0) {
      notApplied.push({ step: "calibration", reason: "missing-calibration" });
    } else applied.push("calibration");
  }
  if (canThreshold) {
    if (thresholdFailed !== undefined)
      notApplied.push({ step: "amplitudeThreshold", reason: thresholdFailed });
    if (effectiveThreshold !== undefined) applied.push("amplitudeThreshold");
  }
  if (dead?.enabled === true) {
    if (withLive > 0) applied.push("deadTime");
    if (withoutLive > 0) notApplied.push({ step: "deadTime", reason: "missing-live-time" });
  }
  if (pressure?.enabled === true) {
    if (pressureMissing) notApplied.push({ step: "pressure", reason: "missing-parameter" });
    if (withoutPressure) notApplied.push({ step: "pressure", reason: "missing-pressure" });
    if (pressureUsed) applied.push("pressure");
  }
  if (binStep !== undefined) applied.push("bin");

  const points: DerivedPoint[] = [...bins.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, b]) => ({
      start,
      counts: b.counts,
      value: b.weighted / b.liveS,
      sigma: Math.sqrt(Math.max(b.var, 1) + b.common * b.common) / b.liveS,
      liveS: b.liveS,
      nominalS: b.nominalS,
      cells: b.cells,
      uncorrected: b.unc,
    }));
  const result: RecipeResult = {
    points,
    binMs: cellKind === "hour" ? Math.max(binMs, HOUR_MS) : binMs,
    quantity: withLive > 0 && withoutLive === 0 ? "rate" : "uncorrectedRate",
    unit: "s⁻¹",
    cellKind,
    applied,
    notApplied,
    excludedCells: excluded,
    calibrationVersions: [...usedVersions].sort((a, b) => a - b),
    provenance: provenance(
      "applyRecipe",
      { steps, physicsVersion: PHYSICS_VERSION },
      { start: fromTs, end: toTs },
    ),
  };
  return effectiveThreshold === undefined ? result : { ...result, effectiveThreshold };
}

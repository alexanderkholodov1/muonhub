/**
 * Pure glue between stored data, views and the comparison statistics (spec 0095 FR15), kept apart
 * from the React page so it is tested on its own.
 */
import type { v2 } from "@muonhub/shared";
import {
  applyRecipe,
  blandAltman,
  chiSquareCompatibility,
  correlationTest,
  crossCorrelation,
  differenceSeries,
  diurnalProfile,
  makeCard,
  ratioSeries,
  rollingCorrelation,
  type BlandAltmanResult,
  type ChiSquareResult,
  type CorrelationResult,
  type DiurnalBin,
  type LagCorrelation,
  type NormalizedPoint,
  type ParameterCard,
  type Provenance,
  type RecipeInput,
  type RollingPoint,
  type ValuePoint,
} from "@muonhub/physics";
import { MINUTE_MS } from "./data";

export type CompareNormalization = "rate" | "area" | "baseline";
export type ChartKind =
  "overlay" | "ratio" | "difference" | "scatter" | "blandAltman" | "diurnal" | "rolling";

export interface CompareInput {
  readonly label: string;
  readonly streamId: string;
  readonly viewId: string;
  readonly viewVersion?: number;
  readonly steps: readonly v2.RecipeStep[];
  readonly areaCm2?: number;
  readonly data: RecipeInput;
}

export interface CompareOptions {
  readonly binMinutes: number;
  readonly normalization: CompareNormalization;
  /** Adds a live-time correction step when the view has none. */
  readonly liveTime: boolean;
  readonly minCoverage: number;
  readonly maxLagBins: number;
  readonly rollingBins: number;
  /** Station offset from UTC (minutes) for the diurnal profile; 0 = UTC. */
  readonly offsetMinutes: number;
  readonly createdAt: number;
  readonly build?: string;
}

export interface CompareResult {
  readonly binMs: number;
  readonly unit: string;
  readonly starts: readonly number[];
  readonly series: readonly (readonly NormalizedPoint[])[];
  readonly absentBins: number;
  readonly ratio: readonly ValuePoint[];
  readonly difference: readonly ValuePoint[];
  readonly pearson: CorrelationResult;
  readonly spearman: CorrelationResult;
  readonly lag: { readonly lags: readonly LagCorrelation[]; readonly best?: LagCorrelation };
  readonly chi2: ChiSquareResult;
  readonly blandAltman: BlandAltmanResult;
  readonly rolling: readonly RollingPoint[];
  readonly diurnal: readonly (readonly DiurnalBin[])[];
  readonly notes: readonly string[];
  readonly card: ParameterCard;
}

const UNITS: Record<CompareNormalization, string> = {
  rate: "s⁻¹",
  area: "s⁻¹·cm⁻²",
  baseline: "relative to own mean",
};

/** The view's steps with the comparison's bin width and, if asked, live-time correction. */
export function stepsFor(steps: readonly v2.RecipeStep[], o: CompareOptions): v2.RecipeStep[] {
  const viewBin = steps.find((s): s is Extract<v2.RecipeStep, { kind: "bin" }> => s.kind === "bin");
  const minutes = Math.max(o.binMinutes, viewBin?.minutes ?? 1);
  const out: v2.RecipeStep[] = steps.filter((s) => s.kind !== "bin");
  if (o.liveTime && !out.some((s) => s.kind === "deadTime"))
    out.push({ kind: "deadTime", enabled: true });
  out.push({ kind: "bin", minutes });
  return out;
}

export function compare(inputs: readonly CompareInput[], o: CompareOptions): CompareResult {
  if (inputs.length < 2) throw new RangeError("compare needs at least two series");
  const provs: Provenance[] = [];
  const notes: string[] = [];
  const results = inputs.map((inp) => {
    const r = applyRecipe(inp.data, stepsFor(inp.steps, o));
    provs.push(r.provenance);
    for (const n of r.notApplied) notes.push(`${inp.label}: ${n.step} not applied (${n.reason})`);
    if (r.excludedCells > 0)
      notes.push(`${inp.label}: ${r.excludedCells} cells left out by the view`);
    return r;
  });
  const binMs = Math.max(...results.map((r) => r.binMs));
  // Coverage: cells over the cells a full bin holds.
  const present = results.map((r) => {
    const cellMs = r.cellKind === "hour" ? 3_600_000 : MINUTE_MS;
    const full = binMs / cellMs;
    return new Map(
      r.points.filter((p) => p.cells / full >= o.minCoverage).map((p) => [p.start, p]),
    );
  });
  const allStarts = new Set<number>();
  for (const r of results) for (const p of r.points) allStarts.add(p.start);
  const starts = [...allStarts].filter((s) => present.every((m) => m.has(s))).sort((a, b) => a - b);
  const series = present.map((m, i) => {
    const inp = inputs[i] as CompareInput;
    const pts = starts.map((s) => m.get(s) as NonNullable<ReturnType<typeof m.get>>);
    let scale = 1;
    if (o.normalization === "area") {
      if (inp.areaCm2 === undefined || !(inp.areaCm2 > 0)) {
        throw new RangeError(`${inp.label}: the device has no active area`);
      }
      scale = 1 / inp.areaCm2;
    }
    if (o.normalization === "baseline") {
      let w = 0;
      let l = 0;
      for (const p of pts) {
        w += p.value * p.liveS;
        l += p.liveS;
      }
      scale = l > 0 && w > 0 ? l / w : 1;
    }
    return pts.map((p): NormalizedPoint => ({
      start: p.start,
      value: p.value * scale,
      sigma: p.sigma * scale,
      counts: p.counts,
      uncorrected: p.uncorrected,
    }));
  });
  const a = series[0] as NormalizedPoint[];
  const b = series[1] as NormalizedPoint[];
  const xa = a.map((p) => p.value);
  const xb = b.map((p) => p.value);
  const ratio = ratioSeries(a, b);
  const difference = differenceSeries(a, b);
  const pearson = correlationTest(xa, xb, "pearson");
  const spearman = correlationTest(xa, xb, "spearman");
  const lag = crossCorrelation(starts, xa, xb, binMs, o.maxLagBins);
  const chi2 = chiSquareCompatibility(a, b, true);
  const ba = blandAltman(a, b);
  const rolling = rollingCorrelation(
    starts,
    xa,
    xb,
    binMs,
    o.rollingBins,
    Math.min(5, o.rollingBins),
  );
  const diurnal = inputs.map((inp) => {
    const d = diurnalProfile(
      inp.data.minutes.map((m) =>
        o.liveTime && m.liveMs !== undefined
          ? { ts: m.ts, n: m.n, liveMs: m.liveMs }
          : { ts: m.ts, n: m.n },
      ),
      o.offsetMinutes,
    );
    provs.push(d.provenance);
    return d.bins;
  });
  provs.push(pearson.provenance, spearman.provenance, chi2.provenance, ba.provenance);
  if (a.some((p) => p.uncorrected) || b.some((p) => p.uncorrected)) {
    notes.push("Some bins are not corrected for dead time (no measured live time).");
  }
  const card = makeCard({
    kind: "comparison",
    inputs: inputs.map((inp) => ({
      streamId: inp.streamId,
      viewId: inp.viewId,
      ...(inp.viewVersion === undefined ? {} : { viewVersion: inp.viewVersion }),
      label: inp.label,
      fromTs: inp.data.fromTs,
      toTs: inp.data.toTs,
    })),
    parameters: {
      binMinutes: binMs / MINUTE_MS,
      normalization: o.normalization,
      liveTime: o.liveTime,
      minCoverage: o.minCoverage,
      maxLagBins: o.maxLagBins,
      rollingBins: o.rollingBins,
      diurnalOffsetMinutes: o.offsetMinutes,
      steps: inputs.map((inp) => stepsFor(inp.steps, o)),
      areasCm2: inputs.map((inp) => inp.areaCm2 ?? null),
    },
    provenances: provs,
    createdAt: o.createdAt,
    ...(o.build === undefined ? {} : { build: o.build }),
  });
  return {
    binMs,
    unit: UNITS[o.normalization],
    starts,
    series,
    absentBins: allStarts.size - starts.length,
    ratio,
    difference,
    pearson,
    spearman,
    lag,
    chi2,
    blandAltman: ba,
    rolling,
    diurnal,
    notes,
    card,
  };
}

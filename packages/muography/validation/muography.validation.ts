/**
 * Software-only validation of the muography chain (spec 0096 FR17, CA3).
 *
 * Reads the bounds declared in `bounds.json` (committed before the first run), simulates open-sky
 * and target runs with the hit-level Monte Carlo (planted opacity map), reconstructs them through
 * event building and tracks, recovers transmission and opacity, writes `REPORT.md`, and asserts
 * every recovered value against its declared bound. Self-consistency only: the simulator and the
 * analysis share the flux model and the CSDA table; the physical validation is outstanding.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  allBinQuadratures,
  binModelTransmission,
  blockTarget,
  buildEvents,
  compareOpenSky,
  foldOpenSky,
  IntegralFluxTable,
  pairwiseAccidentalRate,
  streamAccidentalRate,
  streamCounts,
  plannedMuograph,
  regionOpacity,
  SeededRandom,
  simulateTelescope,
  tallyEvents,
  timeOffsetAccidentals,
  transmissionRatio,
  invertOpacity,
  type OpacityResult,
  FLUX_MODEL_ID,
  OPACITY_TABLE_ID,
  RECONSTRUCTION_VERSION,
  type BinQuadrature,
  type ReconstructionConfig,
  type TelescopeGeometry,
  type OpacityField,
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const boundsText = readFileSync(join(here, "bounds.json"), "utf8");
const B = JSON.parse(boundsText) as {
  setup: {
    pointing: { zenithDeg: number; azimuthDeg: number };
    siteAltitudeM: number;
    detectorOpacityGcm2: number;
    stripEfficiency: number;
    crosstalk: number;
    noiseRateHzPerChannel: number;
    jitterUs: number;
    clockResolutionUs: number;
    reconstruction: ReconstructionConfig;
    openSkyDays: number;
    targetDays: number;
    target: {
      tanX: [number, number];
      tanY: [number, number];
      insideGcm2: number;
      outsideGcm2: number;
    };
    seeds: { openSky: number; target: number; accidentals: number; coverage: number[] };
    coverageDays: { openSky: number; target: number };
    accidentalsRun: {
      seconds: number;
      noiseRateHzPerChannel: number;
      windowUs: number;
      offsetsUs: number[];
    };
    accidentalsClockRun: { resolutionUs: number; windowUs: number };
  };
  bounds: {
    openSky: { minPValue: number; maxNormalizationDeviation: number; normalizationSigmas: number };
    tracks: { minMatchedFraction: number; minCorrectBinFraction: number };
    transmission: {
      minSkyCountsPerBin: number;
      coverage68: [number, number];
      minCoverage95: number;
      maxMeanRatioDeviation: number;
      meanRatioSigmas: number;
    };
    opacity: { maxRelativeError: number; maxSigmas: number };
    accidentals: { maxRelativeDifference: number; plusSigmas: number; asserted?: boolean };
    accidentalsStreams: { maxRelativeDifference: number; plusSigmas: number };
    coverage: { minCoveringSeeds: number; maxAbsMeanPull: number };
  };
};
const S = B.setup;
const DAY = 86400;

const geometry: TelescopeGeometry = plannedMuograph(S.pointing);
const table = new IntegralFluxTable({ altitudeM: S.siteAltitudeM });
const quads: BinQuadrature[] = allBinQuadratures(geometry, 8);
const efficiencies = new Array<number>(geometry.channelMap.length).fill(S.stripEfficiency);
const planted: OpacityField = blockTarget(
  S.target.tanX,
  S.target.tanY,
  S.target.insideGcm2,
  S.target.outsideGcm2,
);
const cfg = S.reconstruction;

interface RunSummary {
  binCounts: number[];
  stationSingles: number[];
  tracks: number;
  ambiguous: number;
  incomplete: number;
  liveS: number;
  geometric: number;
  surviving: number;
}

/** Simulate day by day (bounded memory) and accumulate the reconstructed counts. */
/** A region with this many tracks has a value and both limits; anything else is a failure. */
function measured(r: OpacityResult): { value: number; lower: number; upper: number } {
  if (r.value === null || r.lower === null || r.upper === null)
    throw new Error(`the region gave no opacity (${r.kind})`);
  return { value: r.value, lower: r.lower, upper: r.upper };
}

function run(days: number, seed: number, target?: OpacityField): RunSummary {
  const out: RunSummary = {
    binCounts: new Array<number>(quads.length).fill(0),
    stationSingles: new Array<number>(geometry.stationZCm.length).fill(0),
    tracks: 0,
    ambiguous: 0,
    incomplete: 0,
    liveS: 0,
    geometric: 0,
    surviving: 0,
  };
  for (let d = 0; d < days; d++) {
    const mc = simulateTelescope(
      {
        geometry,
        table,
        durationS: DAY,
        startUs: d * DAY * 1e6,
        detectorOpacityGcm2: S.detectorOpacityGcm2,
        efficiencies,
        crosstalk: S.crosstalk,
        noiseRateHz: S.noiseRateHzPerChannel,
        jitterUs: S.jitterUs,
        resolutionUs: S.clockResolutionUs,
        ...(target !== undefined ? { target } : {}),
      },
      new SeededRandom((seed * 1000 + d) >>> 0),
    );
    const t = tallyEvents(geometry, buildEvents(geometry, mc.hits, cfg));
    t.binCounts.forEach((n, i) => (out.binCounts[i]! += n));
    t.stationSingles.forEach((n, i) => (out.stationSingles[i]! += n));
    out.tracks += t.track;
    out.ambiguous += t.ambiguous;
    out.incomplete += t.incomplete;
    out.liveS += DAY;
    out.geometric += mc.truth.geometricBins.reduce((a, b) => a + b, 0);
    out.surviving += mc.truth.survivingBins.reduce((a, b) => a + b, 0);
  }
  return out;
}

const inside = (q: BinQuadrature): boolean => Math.abs(q.bin.di) <= 1 && Math.abs(q.bin.dj) <= 1;
const outside = (q: BinQuadrature): boolean => Math.abs(q.bin.di) >= 3 || Math.abs(q.bin.dj) >= 3;

function fmt(x: number, digits = 3): string {
  if (Number.isNaN(x)) return "—";
  if (!Number.isFinite(x)) return x > 0 ? "∞" : "−∞";
  return Math.abs(x) >= 1e4 || (Math.abs(x) < 1e-3 && x !== 0)
    ? x.toExponential(digits - 1)
    : x.toFixed(digits);
}

it("recovers the planted values within the declared bounds", () => {
  const started = Date.now();
  const lines: string[] = [];
  const checks: {
    name: string;
    value: string;
    bound: string;
    pass: boolean;
    asserted: boolean;
  }[] = [];
  const check = (
    name: string,
    value: string,
    bound: string,
    pass: boolean,
    asserted = true,
  ): void => {
    checks.push({ name, value, bound, pass, asserted });
  };

  // 1. Open sky vs the acceptance-folded model.
  const sky = run(S.openSkyDays, S.seeds.openSky);
  const fold = foldOpenSky(geometry, table, {
    detectorOpacityGcm2: S.detectorOpacityGcm2,
    efficiencies,
    quadratures: quads,
  });
  const expected = fold.bins.map((b) => b.rate * sky.liveS);
  const cmp = compareOpenSky(sky.binCounts, expected);
  const normDev = Math.abs(cmp.normalization - 1);
  check(
    "open sky: deviance p-value",
    fmt(cmp.pValue ?? NaN, 3),
    `≥ ${B.bounds.openSky.minPValue}`,
    (cmp.pValue ?? 0) >= B.bounds.openSky.minPValue,
  );
  check(
    "open sky: fitted normalization â",
    `${fmt(cmp.normalization, 4)} ± ${fmt(cmp.normalizationError, 4)}`,
    `|â − 1| ≤ ${B.bounds.openSky.maxNormalizationDeviation} and ≤ ${B.bounds.openSky.normalizationSigmas} σ`,
    normDev <= B.bounds.openSky.maxNormalizationDeviation &&
      normDev <= B.bounds.openSky.normalizationSigmas * cmp.normalizationError,
  );

  // 2. Planted tracks: one open-sky day with truth records, matched by device time.
  const truthRun = simulateTelescope(
    {
      geometry,
      table,
      durationS: DAY,
      detectorOpacityGcm2: S.detectorOpacityGcm2,
      efficiencies,
      crosstalk: S.crosstalk,
      noiseRateHz: S.noiseRateHzPerChannel,
      jitterUs: S.jitterUs,
      resolutionUs: S.clockResolutionUs,
      keepTruthTracks: true,
    },
    new SeededRandom(S.seeds.openSky + 7),
  );
  const recTracks = buildEvents(geometry, truthRun.hits, cfg).flatMap((e) =>
    e.track ? [e.track] : [],
  );
  const truthTracks = truthRun.truth.tracks!;
  let k = 0;
  let matched = 0;
  let correct = 0;
  for (const tr of recTracks) {
    while (k < truthTracks.length && truthTracks[k]!.tUs < tr.tUs - 2) k++;
    const cand = truthTracks[k];
    if (cand !== undefined && Math.abs(cand.tUs - tr.tUs) <= 2) {
      matched++;
      if (cand.bin === tr.bin) correct++;
    }
  }
  const matchedFraction = matched / recTracks.length;
  const correctFraction = correct / Math.max(1, matched);
  check(
    "tracks: reconstructed tracks matched to a planted muon",
    `${fmt(matchedFraction, 4)} (${matched}/${recTracks.length})`,
    `≥ ${B.bounds.tracks.minMatchedFraction}`,
    matchedFraction >= B.bounds.tracks.minMatchedFraction,
  );
  check(
    "tracks: matched tracks in the planted direction bin",
    `${fmt(correctFraction, 4)}`,
    `≥ ${B.bounds.tracks.minCorrectBinFraction}`,
    correctFraction >= B.bounds.tracks.minCorrectBinFraction,
  );

  // 3. Target run and transmission per bin.
  const tgt = run(S.targetDays, S.seeds.target, planted);
  const plantedT = quads.map((q) => binModelTransmission(q, table, planted, S.detectorOpacityGcm2));
  let used = 0;
  let cover68 = 0;
  let cover95 = 0;
  let sw = 0;
  let swr = 0;
  const binRows: string[] = [];
  quads.forEach((q, i) => {
    const ns = sky.binCounts[i]!;
    const nt = tgt.binCounts[i]!;
    if (ns < B.bounds.transmission.minSkyCountsPerBin) return;
    used++;
    const t68 = transmissionRatio(nt, tgt.liveS, ns, sky.liveS);
    const t95 = transmissionRatio(nt, tgt.liveS, ns, sky.liveS, { cl: 0.95 });
    const p = plantedT[i]!;
    if (t68.interval.lower <= p && p <= t68.interval.upper) cover68++;
    if (t95.interval.lower <= p && p <= t95.interval.upper) cover95++;
    if (t68.value !== null && t68.relativeErrorLargeCount !== null) {
      const r = t68.value / p;
      const s = r * t68.relativeErrorLargeCount;
      sw += 1 / (s * s);
      swr += r / (s * s);
    }
    if (inside(q) || (q.bin.dj === 0 && q.bin.di % 2 === 0)) {
      const o = invertOpacity(q, table, t68, S.detectorOpacityGcm2);
      binRows.push(
        `| (${q.bin.di}, ${q.bin.dj}) | ${ns} | ${nt} | ${fmt(p, 4)} | ${fmt(t68.value ?? NaN, 4)} [${fmt(t68.interval.lower, 4)}, ${fmt(t68.interval.upper, 4)}] | ${fmt(o.value ?? NaN, 1)} [${fmt(o.lower ?? NaN, 1)}, ${fmt(o.upper ?? NaN, 1)}] | ${inside(q) ? S.target.insideGcm2 : outside(q) ? S.target.outsideGcm2 : "edge"} |`,
      );
    }
  });
  const c68 = cover68 / used;
  const c95 = cover95 / used;
  const meanRatio = swr / sw;
  const meanRatioErr = Math.sqrt(1 / sw);
  const [lo68, hi68] = B.bounds.transmission.coverage68;
  check(
    "transmission: 68.3 % interval coverage of planted T",
    `${fmt(c68, 3)} (${cover68}/${used} bins)`,
    `in [${lo68}, ${hi68}]`,
    c68 >= lo68 && c68 <= hi68,
  );
  check(
    "transmission: 95 % interval coverage of planted T",
    `${fmt(c95, 3)} (${cover95}/${used})`,
    `≥ ${B.bounds.transmission.minCoverage95}`,
    c95 >= B.bounds.transmission.minCoverage95,
  );
  check(
    "transmission: weighted mean of T_measured / T_planted",
    `${fmt(meanRatio, 4)} ± ${fmt(meanRatioErr, 4)}`,
    `|r − 1| ≤ ${B.bounds.transmission.maxMeanRatioDeviation} and ≤ ${B.bounds.transmission.meanRatioSigmas} σ`,
    Math.abs(meanRatio - 1) <= B.bounds.transmission.maxMeanRatioDeviation &&
      Math.abs(meanRatio - 1) <= B.bounds.transmission.meanRatioSigmas * meanRatioErr,
  );

  // 4. Opacity per region (ML over the region's bins).
  const regionResults: {
    name: string;
    planted: number;
    value: number;
    lower: number;
    upper: number;
  }[] = [];
  for (const [name, sel, x] of [
    ["inside", inside, S.target.insideGcm2],
    ["outside", outside, S.target.outsideGcm2],
  ] as const) {
    const data = quads.flatMap((q, i) =>
      sel(q) && sky.binCounts[i]! >= B.bounds.transmission.minSkyCountsPerBin
        ? [{ quadrature: q, nTarget: tgt.binCounts[i]!, nSky: sky.binCounts[i]! }]
        : [],
    );
    const r = measured(regionOpacity(data, tgt.liveS, sky.liveS, table, S.detectorOpacityGcm2));
    regionResults.push({ name, planted: x, ...r });
    const sigma = r.value >= x ? r.value - r.lower : r.upper - r.value;
    const rel = Math.abs(r.value - x) / x;
    check(
      `opacity (${name}, ${data.length} bins): X̂ vs planted ${x} g/cm²`,
      `${fmt(r.value, 1)} [${fmt(r.lower, 1)}, ${fmt(r.upper, 1)}] (rel. error ${fmt(rel, 4)})`,
      `≤ ${B.bounds.opacity.maxRelativeError} relative and ≤ ${B.bounds.opacity.maxSigmas} σ`,
      rel <= B.bounds.opacity.maxRelativeError &&
        Math.abs(r.value - x) <= B.bounds.opacity.maxSigmas * sigma,
    );
  }

  // 5. Accidentals: time-offset vs pairwise, heavy noise.
  const A = S.accidentalsRun;
  const accCfg = { ...cfg, windowUs: A.windowUs };
  const noisy = simulateTelescope(
    {
      geometry,
      table,
      durationS: A.seconds,
      detectorOpacityGcm2: S.detectorOpacityGcm2,
      efficiencies,
      noiseRateHz: A.noiseRateHzPerChannel,
      jitterUs: S.jitterUs,
      resolutionUs: 0,
    },
    new SeededRandom(S.seeds.accidentals),
  );
  const nt = tallyEvents(geometry, buildEvents(geometry, noisy.hits, accCfg));
  const pair = pairwiseAccidentalRate(
    A.windowUs,
    nt.stationSingles[0]!,
    nt.stationSingles[1]!,
    A.seconds,
  );
  const off = timeOffsetAccidentals(geometry, noisy.hits, accCfg, A.offsetsUs);
  const predicted = pair.rate * A.seconds;
  const combined = Math.sqrt(off.perRunError ** 2 + (pair.error * A.seconds) ** 2);
  const accOk =
    Math.abs(off.perRun - predicted) <=
    B.bounds.accidentals.maxRelativeDifference * predicted +
      B.bounds.accidentals.plusSigmas * combined;
  check(
    "accidentals: time-offset vs 2·τc·R₁·R₂",
    `${fmt(off.perRun, 1)} ± ${fmt(off.perRunError, 1)} vs ${fmt(predicted, 1)} ± ${fmt(pair.error * A.seconds, 1)} per run`,
    `|Δ| ≤ ${B.bounds.accidentals.maxRelativeDifference}·pairwise + ${B.bounds.accidentals.plusSigmas} σ`,
    accOk,
    B.bounds.accidentals.asserted !== false,
  );
  // Amendment after run 1: per-plane stream estimate (see bounds.json "amendments").
  const streams = streamAccidentalRate(A.windowUs, streamCounts(geometry, noisy.hits), A.seconds);
  const sPred = streams.rate * A.seconds;
  const sComb = Math.sqrt(off.perRunError ** 2 + (streams.error * A.seconds) ** 2);
  check(
    "accidentals (amendment 1): time-offset vs Σᵢ Rᵢ Πⱼ≠ᵢ (1 − e^(−Rⱼτ)) over the 4 planes",
    `${fmt(off.perRun, 1)} ± ${fmt(off.perRunError, 1)} vs ${fmt(sPred, 1)} ± ${fmt(streams.error * A.seconds, 1)} per run`,
    `|Δ| ≤ ${B.bounds.accidentalsStreams.maxRelativeDifference}·estimate + ${B.bounds.accidentalsStreams.plusSigmas} σ`,
    Math.abs(off.perRun - sPred) <=
      B.bounds.accidentalsStreams.maxRelativeDifference * sPred +
        B.bounds.accidentalsStreams.plusSigmas * sComb,
  );

  // Amendment 2: the same run read by the clock of the assumed format, which counts whole µs.
  const C = S.accidentalsClockRun;
  const clockCfg = { ...cfg, windowUs: C.windowUs };
  const ticked = simulateTelescope(
    {
      geometry,
      table,
      durationS: A.seconds,
      detectorOpacityGcm2: S.detectorOpacityGcm2,
      efficiencies,
      noiseRateHz: A.noiseRateHzPerChannel,
      jitterUs: S.jitterUs,
      resolutionUs: C.resolutionUs,
    },
    new SeededRandom(S.seeds.accidentals),
  );
  const cOff = timeOffsetAccidentals(geometry, ticked.hits, clockCfg, A.offsetsUs);
  const cStreams = streamAccidentalRate(
    C.windowUs,
    streamCounts(geometry, ticked.hits),
    A.seconds,
    C.resolutionUs,
  );
  const cPred = cStreams.rate * A.seconds;
  const cComb = Math.sqrt(cOff.perRunError ** 2 + (cStreams.error * A.seconds) ** 2);
  check(
    `accidentals (amendment 2): the same with a ${C.resolutionUs} µs clock and a ${C.windowUs} µs window`,
    `${fmt(cOff.perRun, 1)} ± ${fmt(cOff.perRunError, 1)} vs ${fmt(cPred, 1)} ± ${fmt(cStreams.error * A.seconds, 1)} per run`,
    `|Δ| ≤ ${B.bounds.accidentalsStreams.maxRelativeDifference}·estimate + ${B.bounds.accidentalsStreams.plusSigmas} σ`,
    Math.abs(cOff.perRun - cPred) <=
      B.bounds.accidentalsStreams.maxRelativeDifference * cPred +
        B.bounds.accidentalsStreams.plusSigmas * cComb,
  );

  // 6. Coverage over independent seeds (inside region).
  let covering = 0;
  const pulls: number[] = [];
  const seedRows: string[] = [];
  for (const seed of S.seeds.coverage) {
    const s = run(S.coverageDays.openSky, seed);
    const t = run(S.coverageDays.target, seed + 500, planted);
    const data = quads.flatMap((q, i) =>
      inside(q) ? [{ quadrature: q, nTarget: t.binCounts[i]!, nSky: s.binCounts[i]! }] : [],
    );
    const r = measured(regionOpacity(data, t.liveS, s.liveS, table, S.detectorOpacityGcm2));
    const x = S.target.insideGcm2;
    const covers = r.lower <= x && x <= r.upper;
    if (covers) covering++;
    const sigma = r.value >= x ? r.value - r.lower : r.upper - r.value;
    pulls.push((r.value - x) / sigma);
    seedRows.push(
      `| ${seed} | ${fmt(r.value, 1)} | [${fmt(r.lower, 1)}, ${fmt(r.upper, 1)}] | ${covers ? "yes" : "no"} |`,
    );
  }
  const meanPull = pulls.reduce((a, b) => a + b, 0) / pulls.length;
  check(
    "coverage: seeds whose 68.3 % interval covers the planted inside opacity",
    `${covering}/${S.seeds.coverage.length}`,
    `≥ ${B.bounds.coverage.minCoveringSeeds}`,
    covering >= B.bounds.coverage.minCoveringSeeds,
  );
  check(
    "coverage: mean pull",
    fmt(meanPull, 3),
    `|mean| ≤ ${B.bounds.coverage.maxAbsMeanPull}`,
    Math.abs(meanPull) <= B.bounds.coverage.maxAbsMeanPull,
  );

  // Report.
  const sha = createHash("sha256").update(boundsText).digest("hex");
  const asserted = checks.filter((c) => c.asserted);
  const allPass = asserted.every((c) => c.pass);
  lines.push(
    "# Muography validation report (software only)",
    "",
    "> Generated by `pnpm --filter @muonhub/muography validate` (spec 0096 FR17). Synthetic data only.",
    "> This is a **self-consistency** check: the simulator and the analysis share the flux model",
    `> (\`${FLUX_MODEL_ID}\`) and the CSDA table (\`${OPACITY_TABLE_ID}\`). The real-instrument and`,
    "> physical-target validation remain **outstanding** (the muograph's output format, geometry and",
    "> timing are not yet identified).",
    "",
    `- Result: **${allPass ? "all asserted bounds met" : "SOME BOUNDS FAILED"}** (${asserted.filter((c) => c.pass).length}/${asserted.length} asserted; ${checks.length - asserted.length} reported only)`,
    `- Bounds: \`validation/bounds.json\`, SHA-256 \`${sha}\`. Declared before run 1 (commit 587b6b2); amendment 1 declared after run 1 (commit c89a7ae), amendment 2 on 2026-12-22 after an independent review and committed together with its run, under the bound of amendment 1 — see \`REPORT-run1.md\` for the failed pairwise bound.`,
    `- Reconstruction version ${RECONSTRUCTION_VERSION}; window ${cfg.windowUs} µs; max cluster ${cfg.maxClusterSize}; ambiguity "${cfg.ambiguity}"`,
    `- Geometry ${geometry.label}, pointing zenith ${S.pointing.zenithDeg}°, azimuth ${S.pointing.azimuthDeg}°; site ${S.siteAltitudeM} m; detector opacity ${S.detectorOpacityGcm2} g/cm²`,
    `- Open sky ${S.openSkyDays} d: ${sky.tracks} tracks (${sky.ambiguous} ambiguous, ${sky.incomplete} incomplete events); target ${S.targetDays} d: ${tgt.tracks} tracks; planted muons crossing both stations: ${sky.geometric} (sky), ${tgt.surviving} of ${tgt.geometric} surviving (target)`,
    `- Expected open-sky rate (folded, efficiencies ${S.stripEfficiency}): ${fmt(fold.totalRate, 4)} s⁻¹`,
    `- Run time ${((Date.now() - started) / 1000).toFixed(0)} s`,
    "",
    "## Checks",
    "",
    "| Check | Recovered | Declared bound | Pass |",
    "|---|---|---|---|",
    ...checks.map(
      (c) =>
        `| ${c.name} | ${c.value} | ${c.bound.replaceAll("|", "\\|")} | ${c.pass ? "yes" : "**NO**"}${c.asserted ? "" : " (reported, not asserted)"} |`,
    ),
    "",
    "## Per-bin transmission and opacity (68.3 % intervals, and 95 % one-sided limits where there is no value; inside bins and the dj = 0 row)",
    "",
    "| Bin (Δi, Δj) | N sky | N target | T planted | T measured [interval] | X (g/cm²) [interval] | X planted |",
    "|---|---|---|---|---|---|---|",
    ...binRows,
    "",
    "## Coverage seeds (inside region, 1 d + 1 d each)",
    "",
    "| Seed | X̂ | 68.3 % interval | Covers 600 |",
    "|---|---|---|---|",
    ...seedRows,
    "",
  );
  writeFileSync(join(here, "REPORT.md"), lines.join("\n"));

  for (const c of asserted)
    expect.soft(c.pass, `${c.name}: ${c.value} (bound ${c.bound})`).toBe(true);
});

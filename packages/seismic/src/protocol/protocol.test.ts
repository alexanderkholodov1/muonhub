import { describe, expect, it } from "vitest";
import { createSeededRng } from "@muonhub/physics";
import type { ChannelMinuteFeatures } from "../features.js";
import { gaussianSource } from "../test-helpers.js";
import { canonicalJson } from "./canonical.js";
import {
  HONESTY_NOTICE,
  binInputs,
  laggedStatistic,
  runExploratoryCorrelation,
  type ParticleMinuteLike,
} from "./correlation.js";
import {
  assertFrozen,
  familySize,
  freezePreRegistration,
  instantiateProtocol,
  templateHash,
  validatePreRegistration,
  type ProtocolTemplate,
} from "./preregistration.js";
import { EXPLORATORY_TEMPLATE_V1, EXPLORATORY_TEMPLATE_V2 } from "./preregistrations.js";
import { sha256Hex, utf8Bytes } from "./sha256.js";

const T0 = Date.UTC(2026, 11, 1, 0, 0, 0);
const IDS = { particleStreamId: "p".repeat(20), seismicStreamId: "s".repeat(20) };

describe("SHA-256 and canonical JSON", () => {
  it("passes the FIPS 180-4 vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(sha256Hex("a".repeat(1000))).toBe(
      "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3",
    );
  });
  it("encodes UTF-8", () => {
    expect([...utf8Bytes("aé€😀")]).toEqual([
      0x61, 0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80,
    ]);
    expect([...utf8Bytes("\ud800")]).toEqual([0xef, 0xbf, 0xbd]);
  });
  it("sorts keys at every level and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: null }], c: undefined } })).toBe(
      '{"a":{"d":[2,{"x":null,"y":1}]},"b":1}',
    );
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(RangeError);
    expect(() => canonicalJson(undefined)).toThrow(TypeError);
  });
});

describe("pre-registration", () => {
  it("pins the committed template (editing it is a new, named template)", () => {
    expect(templateHash(EXPLORATORY_TEMPLATE_V1)).toBe(
      "d1e220d5c7aca65fb878cf7ed3b26dd5dc1e88cd11088b8e271b107c8b5e2802",
    );
    expect(templateHash(EXPLORATORY_TEMPLATE_V2)).toBe(
      "f600c509f53e11cd4fcbcc9aba2e088ab8468d3d3f68bd3c6021244456886812",
    );
    expect(familySize(EXPLORATORY_TEMPLATE_V1)).toBe(2 * 49 * 1);
  });

  const base = {
    fromTs: T0,
    toTs: T0 + 40 * 86_400_000,
    registeredAt: "2026-12-19T00:00:00Z",
    particleStreamId: "p".repeat(20),
    seismicStreamId: "s".repeat(20),
  };

  it("freezes, and refuses to run once changed", () => {
    const frozen = freezePreRegistration(instantiateProtocol(EXPLORATORY_TEMPLATE_V1, base));
    expect(frozen.hash).toBe(sha256Hex(frozen.canonical));
    expect(() => assertFrozen(frozen)).not.toThrow();
    const altered = { ...frozen, protocol: { ...frozen.protocol, alpha: 0.1 } };
    expect(() => assertFrozen(altered)).toThrow(/changed after it was frozen/);
    expect(() =>
      runExploratoryCorrelation(altered, { ...IDS, particle: [], seismic: [] }),
    ).toThrow();
  });

  it("lists every problem of an invalid object", () => {
    const bad = {
      ...instantiateProtocol(EXPLORATORY_TEMPLATE_V1, {
        ...base,
        toTs: T0 - 1,
        registeredAt: "nope",
        particleStreamId: "",
      }),
      version: 2 as unknown as 1,
      observables: { particle: "live-time-corrected-rate" as const, seismic: [] },
      aggregation: { binMinutes: 0.5, minCoverage: 0 },
      lags: { minBins: 3, maxBins: 1, step: 0 },
      windows: [{ fromFraction: 0.5, toFraction: 0.2 }],
      null: { method: "phase" as const, surrogates: 5, seed: 1.5, blockLength: 0 },
      minPairs: 1,
      alpha: 1,
    };
    expect(validatePreRegistration(bad)).toHaveLength(15);
    expect(validatePreRegistration({ ...bad, windows: [] })).toContain("at least one window");
    expect(() => freezePreRegistration(bad)).toThrow(RangeError);
  });
});

function ar1(n: number, phi: number, g: () => number): number[] {
  const out: number[] = [];
  let v = g() / Math.sqrt(1 - phi * phi);
  for (let i = 0; i < n; i++) {
    v = phi * v + g();
    out.push(v);
  }
  return out;
}

function ch(
  channel: number,
  bandRms: number | undefined,
  triggers: number | undefined,
): ChannelMinuteFeatures {
  const base = { channel, samples: 6000, mean: 0, rms: 1, peak: 3, min: -3, max: 3 };
  return bandRms === undefined
    ? { ...base, warmup: true }
    : { ...base, bandRms, triggers: triggers ?? 0, warmup: false };
}

const FAST: ProtocolTemplate = {
  ...EXPLORATORY_TEMPLATE_V1,
  observables: {
    particle: "live-time-corrected-rate",
    seismic: [{ feature: "bandRms", channel: 0 }],
  },
  aggregation: { binMinutes: 1, minCoverage: 1 },
  lags: { minBins: -6, maxBins: 6, step: 1 },
  nuisance: { covariates: [], residualize: "particle" },
  null: { method: "phase", surrogates: 99, seed: 1, blockLength: "rule" },
  minPairs: 24,
};

function frozenFast(n: number, seed: number, over: Partial<ProtocolTemplate> = {}) {
  return freezePreRegistration(
    instantiateProtocol(
      { ...FAST, ...over, null: { ...FAST.null, seed, ...(over.null ?? {}) } },
      {
        fromTs: T0,
        toTs: T0 + n * 60_000,
        registeredAt: "2026-12-19T00:00:00Z",
        particleStreamId: "p".repeat(20),
        seismicStreamId: "s".repeat(20),
      },
    ),
  );
}

function series(particle: number[], seismic: number[]) {
  return {
    ...IDS,
    particle: particle.map((v, i): ParticleMinuteLike => ({
      ts: T0 + i * 60_000,
      n: v,
      liveMs: 60_000,
    })),
    seismic: seismic.map((v, i) => ({ ts: T0 + i * 60_000, channels: [ch(0, v, 0)] })),
  };
}

describe("exploratory correlation", () => {
  it("keeps the family-wise false-positive rate on independent AR(1) pairs", () => {
    const g = gaussianSource(77);
    const trials = 100;
    let rejected = 0;
    for (let t = 0; t < trials; t++) {
      const n = 256;
      const r = runExploratoryCorrelation(
        // 19 surrogates: the family-wise test rejects only when no surrogate maximum reaches the
        // observed one, so its size is exactly 1/20 = α; more surrogates would only cost time.
        frozenFast(n, t + 1, { null: { ...FAST.null, seed: t + 1, surrogates: 19 } }),
        series(
          ar1(n, 0.9, g).map((v) => 1000 + 10 * v),
          ar1(n, 0.9, g).map((v) => 50 + v),
        ),
      );
      if (r.belowAlpha) rejected += 1;
    }
    // Binomial 99 % upper bound around α = 0.05 for 100 trials.
    expect(rejected / trials).toBeLessThanOrEqual(0.05 + 2.576 * Math.sqrt((0.05 * 0.95) / trials));
  });

  it("recovers an injected lagged signal at its lag (seismic leading by 4 bins)", () => {
    const g = gaussianSource(5);
    const n = 300;
    const s = ar1(n, 0.8, g);
    const noise = ar1(n, 0.8, g);
    const p = noise.map((v, t) => 1000 + 10 * v + 25 * (t >= 4 ? (s[t - 4] as number) : 0));
    const r = runExploratoryCorrelation(
      frozenFast(n, 9, { null: { ...FAST.null, surrogates: 199 } }),
      series(p, s),
    );
    expect(r.best?.lagBins).toBe(4);
    expect(r.familyPValue).toBeLessThanOrEqual(0.01);
    expect(r.belowAlpha).toBe(true);
    expect(r.familySize).toBe(13);
    expect(r.nullDistribution).toHaveLength(199);
    expect(r.notice).toBe(HONESTY_NOTICE);
  });

  it("works with the block bootstrap and Spearman, and residualizes on covariates", () => {
    const g = gaussianSource(6);
    const n = 200;
    const pressure = ar1(n, 0.95, g).map((v) => 730 + v);
    const s = ar1(n, 0.7, g);
    const particle: ParticleMinuteLike[] = pressure.map((pr, i) => ({
      ts: T0 + i * 60_000,
      n: 1000 - 5 * (pr - 730) + g(),
      liveMs: 60_000,
      pressureHpa: pr,
      temperatureC: 20 + 0.01 * i + 0.1 * g(),
    }));
    const r = runExploratoryCorrelation(
      frozenFast(n, 3, {
        statistic: "spearman",
        nuisance: { covariates: ["pressure", "temperature", "nmdb"], residualize: "both" },
        null: { method: "block-bootstrap", surrogates: 49, seed: 3, blockLength: "rule" },
      }),
      { ...series([], s), particle, nmdb: [{ ts: T0, value: Number.NaN }] },
    );
    expect(r.usedCovariates).toEqual(["pressure", "temperature"]);
    expect(r.limitations.join(" ")).toContain('Covariate "nmdb"');
    expect(r.regression.particle.status).toBe("ok");
    expect(Math.abs((r.regression.particle.coefficients[0] as number) + 5)).toBeLessThan(0.2);
    expect(r.nullMethod.kind).toBe("block-bootstrap");
    expect(r.familyPValue).toBeGreaterThan(0.05);
  });

  it("bins with coverage, live time, warm-up absences and the NMDB reference", () => {
    const frozen = frozenFast(120, 1, {
      aggregation: { binMinutes: 60, minCoverage: 0.5 },
      observables: {
        particle: "live-time-corrected-rate",
        seismic: [
          { feature: "bandRms", channel: 0 },
          { feature: "triggers", channel: "sum" },
        ],
      },
      nuisance: { covariates: ["nmdb"], residualize: "particle" },
    });
    const particle: ParticleMinuteLike[] = Array.from({ length: 40 }, (_, i) => ({
      ts: T0 + i * 60_000,
      n: 100,
      ...(i < 20 ? { liveMs: 50_000 } : {}),
    }));
    const seismic = Array.from({ length: 120 }, (_, i) => ({
      ts: T0 + i * 60_000,
      channels: i < 70 ? [ch(0, 2, 1), ch(1, 2, 2)] : [ch(0, undefined, undefined), ch(1, 2, 0)],
    }));
    const b = binInputs(frozen, {
      ...IDS,
      particle,
      seismic,
      nmdb: [
        { ts: T0 + 60_000 * 5, value: 7 },
        { ts: T0 - 1, value: 1 },
      ],
    });
    expect(b.binStarts).toEqual([T0, T0 + 3_600_000]);
    // 20 minutes at 50 s live + 20 at nominal 60 s: 4000 counts over 2 200 000 ms.
    expect(b.particleRate[0]).toBeCloseTo((4000 / 2_200_000) * 60_000, 9);
    expect(b.particleRate[1]).toBeNaN();
    expect(b.nominalLiveTime).toBe(true);
    expect(b.seismic[0]?.[0]).toBe(2);
    expect(b.seismic[0]?.[1]).toBeNaN(); // 10 of 60 minutes outside warm-up: below coverage
    expect(b.seismic[1]?.[0]).toBe(3);
    expect(b.covariates.nmdb).toEqual([7, Number.NaN]);
    const r = runExploratoryCorrelation(frozen, { ...IDS, particle, seismic });
    expect(r.computableTrials).toBe(0);
    expect(r.familyPValue).toBeNaN();
    expect(r.limitations.join(" ")).toMatch(/not dead-time corrected.*No trial had enough pairs/s);
  });

  it("computes lagged statistics over finite pairs only", () => {
    const x = [1, 2, 3, 4, 5, Number.NaN];
    const y = [2, 4, 6, 8, 10, 12];
    expect(laggedStatistic(x, y, 0, 0, 6, "pearson", 3)).toEqual({ value: 1, pairs: 5 });
    expect(laggedStatistic(x, y, 1, 0, 6, "spearman", 3).pairs).toBe(4);
    expect(laggedStatistic(x, y, 0, 0, 6, "pearson", 6).value).toBeNaN();
    expect(laggedStatistic([1, 1, 2, 3], [1, 1, 2, 3], 0, 0, 4, "spearman", 3).value).toBeCloseTo(
      1,
      12,
    );
  });

  it("template 2 is not fooled by drifts, one extreme bin or a shared daily cycle", () => {
    const g = gaussianSource(31);
    const n = 168;
    const cases: Record<string, () => [number[], number[]]> = {
      drift: () => [
        ar1(n, 0.5, g).map((v, i) => v + (4 * i) / n),
        ar1(n, 0.5, g).map((v, i) => v - (4 * i) / n),
      ],
      outlier: () => [ar1(n, 0.5, g).map((v, i) => (i === 60 ? v + 12 : v)), ar1(n, 0.5, g)],
      day: () => [
        ar1(n, 0.5, g).map((v, i) => v + 1.2 * Math.sin(i / 3.82)),
        ar1(n, 0.5, g).map((v, i) => v + 1.2 * Math.sin(i / 3.82 + 1)),
      ],
    };
    for (const [name, make] of Object.entries(cases)) {
      let rejected = 0;
      for (let t = 0; t < 40; t++) {
        const [p, s] = make();
        const r = runExploratoryCorrelation(
          frozenFast(n, t + 1, {
            lags: EXPLORATORY_TEMPLATE_V2.lags,
            statistic: EXPLORATORY_TEMPLATE_V2.statistic,
            nuisance: { covariates: ["time"], residualize: "both" },
            null: { ...EXPLORATORY_TEMPLATE_V2.null, seed: t + 1, surrogates: 19 },
          }),
          series(
            p.map((v) => 1000 + 10 * v),
            s,
          ),
        );
        if (r.belowAlpha) rejected += 1;
      }
      // Expected 2 of 40; more than 6 has a chance of 0.3 %.
      expect(rejected, name).toBeLessThanOrEqual(6);
    }
  });

  it("says what weakens the result, and refuses data of other streams", () => {
    const g = gaussianSource(12);
    const data = series(ar1(100, 0.5, g), ar1(100, 0.5, g));
    expect(() =>
      runExploratoryCorrelation(frozenFast(100, 1), { ...data, seismicStreamId: "x" }),
    ).toThrow(/pre-registered streams/);
    const late = runExploratoryCorrelation(frozenFast(100, 1), data);
    expect(late.prospective).toBe(false); // fixed on 19 December for a span of 1 December
    expect(late.limitations.join(" ")).toMatch(/after the span began.*clock quality.*unknown/s);

    const early = freezePreRegistration({
      ...frozenFast(100, 1, { nuisance: { covariates: ["temperature"], residualize: "both" } })
        .protocol,
      registeredAt: "2026-11-30T00:00:00Z",
    });
    const recipe = { id: early.protocol.recipe.id, version: 99 };
    const r = runExploratoryCorrelation(early, {
      ...data,
      timeSources: ["ntp", "none"],
      particle: data.particle.map((m) => ({ ...m, temperatureC: 20 })),
      seismic: data.seismic.map((m, i) => (i < 3 ? { ...m, recipe } : m)),
    });
    expect(r.prospective).toBe(true);
    // A thermometer that never moves is dropped; it does not make the test not computable.
    expect(r.usedCovariates).toEqual([]);
    expect(r.computableTrials).toBeGreaterThan(0);
    expect(r.bins).toMatchObject({ particle: 100, used: 100, seismic: [97] });
    expect(r.limitations.join(" ")).toMatch(/3 seismic minutes.*no synchronized.*never changes/s);
    const partial = runExploratoryCorrelation(early, {
      ...data,
      particle: data.particle.map((m, i) => (i < 24 ? { ...m, temperatureC: i } : m)),
    });
    expect(partial.limitations.join(" ")).toContain("present in only 24 of 100 bins");
    expect(partial.bins.used).toBe(100);
  });

  it("uses a seeded, reproducible null", () => {
    const g = gaussianSource(8);
    const data = series(ar1(100, 0.5, g), ar1(100, 0.5, g));
    const a = runExploratoryCorrelation(frozenFast(100, 4), data);
    const b = runExploratoryCorrelation(frozenFast(100, 4), data);
    expect(a.nullDistribution).toEqual(b.nullDistribution);
    expect(createSeededRng(1)()).toBe(createSeededRng(1)());
  });
});

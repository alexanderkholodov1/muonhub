/**
 * A learned model of the hourly rate, judged against the deterministic one (spec 0102, proof of
 * concept; backlog B-P-04). Ridge regression on pressure, temperature, their squares and product, and
 * the 24 h and 12 h harmonics; the reference is a straight line in pressure alone.
 *
 * The data are split in time (first 70 % to learn, last 30 % to judge), never at random: neighbouring
 * hours are correlated and a random split would let the model see the answer. The claim "it adds
 * something" needs the daily means of the difference of squared errors to be > 2 standard errors.
 * It never changes stored data nor any corrected rate.
 */
import { mean, solveLinear, variance } from "./math.js";
import { provenance, type Provenance, type ResultStatus } from "./provenance.js";

export interface LearnHour {
  readonly hourStart: number;
  readonly rate: number;
  readonly sigma: number;
  readonly pressureHpa: number;
  readonly temperatureC: number;
}

export interface LearnedRate {
  readonly status: ResultStatus;
  readonly trainHours: number;
  readonly testHours: number;
  /** Root mean square error on the hours that were not used to learn (s⁻¹). */
  readonly rms: {
    readonly constant: number;
    readonly pressure: number;
    readonly learned: number;
    /** What counting statistics alone leave: no model can go below it. */
    readonly floor: number;
  };
  /** The learned model beats pressure alone by more than 2 standard errors. */
  readonly better: boolean;
  readonly lambda: number;
  readonly test: readonly { hourStart: number; rate: number; learned: number }[];
  readonly provenance: Provenance;
}

const DAY = 86_400_000;
export const MIN_LEARN_HOURS = 240;

const features = (h: LearnHour): number[] => {
  const a = (2 * Math.PI * (h.hourStart % DAY)) / DAY;
  const [p, t] = [h.pressureHpa, h.temperatureC];
  return [p, t, p * p, t * t, p * t, Math.sin(a), Math.cos(a), Math.sin(2 * a), Math.cos(2 * a)];
};

type Model = (x: readonly number[]) => number;

function ridge(x: readonly number[][], y: readonly number[], lambda: number): Model | undefined {
  const k = x[0]?.length ?? 0;
  const mu = Array.from({ length: k }, (_, j) => mean(x.map((r) => r[j]!)));
  const sd = Array.from({ length: k }, (_, j) => Math.sqrt(variance(x.map((r) => r[j]!))));
  const used = sd
    .map((s, j) => (s > 1e-9 * Math.max(1, Math.abs(mu[j]!)) ? j : -1))
    .filter((j) => j >= 0);
  const z = (r: readonly number[]): number[] => used.map((j) => (r[j]! - mu[j]!) / sd[j]!);
  const zs = x.map(z);
  const y0 = mean(y);
  const a = used.map((_, i) =>
    used.map(
      (__, j) => zs.reduce((s, r) => s + r[i]! * r[j]!, 0) + (i === j ? lambda * x.length : 0),
    ),
  );
  const b = used.map((_, i) => zs.reduce((s, r, n) => s + r[i]! * (y[n]! - y0), 0));
  const w = used.length === 0 ? [] : solveLinear(a, b);
  return w === undefined ? undefined : (r) => z(r).reduce((s, v, i) => s + v * w[i]!, y0);
}

const rmsOf = (e: readonly number[]): number => Math.sqrt(mean(e.map((v) => v * v)));

export function learnRate(input: readonly LearnHour[]): LearnedRate {
  const hours = [...input].sort((a, b) => a.hourStart - b.hourStart);
  const cut = Math.floor(hours.length * 0.7);
  const [train, test] = [hours.slice(0, cut), hours.slice(cut)];
  const prov = provenance("learnRate", { split: 0.7, minHours: MIN_LEARN_HOURS });
  const fail: LearnedRate = {
    status: "not-computable",
    trainHours: train.length,
    testHours: test.length,
    rms: { constant: NaN, pressure: NaN, learned: NaN, floor: NaN },
    better: false,
    lambda: NaN,
    test: [],
    provenance: prov,
  };
  if (hours.length < MIN_LEARN_HOURS) return fail;
  const y = (h: readonly LearnHour[]): number[] => h.map((v) => v.rate);
  // The strength of the penalty is chosen inside the learning part only.
  const inner = Math.floor(train.length * 0.8);
  const [fit, tune] = [train.slice(0, inner), train.slice(inner)];
  let lambda = 1;
  let best = Infinity;
  for (const l of [1e-4, 1e-3, 1e-2, 0.1, 1]) {
    const m = ridge(fit.map(features), y(fit), l);
    if (m === undefined) continue;
    const e = rmsOf(tune.map((h) => h.rate - m(features(h))));
    if (e < best) [best, lambda] = [e, l];
  }
  const learned = ridge(train.map(features), y(train), lambda);
  const line = ridge(
    train.map((h) => [h.pressureHpa]),
    y(train),
    0,
  );
  if (learned === undefined || line === undefined) return fail;
  const y0 = mean(y(train));
  const eLine = test.map((h) => h.rate - line([h.pressureHpa]));
  const eLearned = test.map((h) => h.rate - learned(features(h)));
  const daily = new Map<number, number[]>();
  test.forEach((h, i) => {
    const d = Math.floor(h.hourStart / DAY);
    daily.set(d, [...(daily.get(d) ?? []), eLine[i]! ** 2 - eLearned[i]! ** 2]);
  });
  const gains = [...daily.values()].map(mean);
  const se = Math.sqrt(variance(gains) / gains.length);
  return {
    ...fail,
    status: "ok",
    rms: {
      constant: rmsOf(test.map((h) => h.rate - y0)),
      pressure: rmsOf(eLine),
      learned: rmsOf(eLearned),
      floor: rmsOf(test.map((h) => h.sigma)),
    },
    better: gains.length >= 3 && mean(gains) > 2 * se,
    lambda,
    test: test.map((h) => ({
      hourStart: h.hourStart,
      rate: h.rate,
      learned: learned(features(h)),
    })),
  };
}

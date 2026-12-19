/** Deterministic synthetic seismic records for tests (no I/O). */
import { createSeededRng } from "@muonhub/physics";

export function gaussianSource(seed: number): () => number {
  const rng = createSeededRng(seed);
  return () => {
    const u = 1 - rng();
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}

export interface Burst {
  readonly at: number;
  readonly amplitude: number;
  readonly freqHz?: number;
  readonly decayS?: number;
}

/** Times and values of one channel: noise σ, a 0.2 Hz microseism, and decaying bursts. */
export function synthetic(o: {
  start: number;
  seconds: number;
  rateHz?: number;
  sigma?: number;
  offset?: number;
  bursts?: readonly Burst[];
  seed?: number;
}): { times: number[]; values: number[] } {
  const rate = o.rateHz ?? 100;
  const g = gaussianSource(o.seed ?? 1);
  const times: number[] = [];
  const values: number[] = [];
  const n = Math.round(o.seconds * rate);
  for (let i = 0; i < n; i++) {
    const t = o.start + (i * 1000) / rate;
    let v = (o.offset ?? 0) + (o.sigma ?? 1) * g() + 3 * Math.sin(2 * Math.PI * 0.2 * (i / rate));
    for (const b of o.bursts ?? []) {
      const dt = (t - b.at) / 1000;
      if (dt >= 0)
        v +=
          b.amplitude *
          Math.exp(-dt / (b.decayS ?? 2)) *
          Math.sin(2 * Math.PI * (b.freqHz ?? 5) * dt);
    }
    times.push(t);
    values.push(v);
  }
  return { times, values };
}

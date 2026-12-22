/** Whether an imported recording looks like an experiment (spec 0110 FR4). A hint, never a decision. */
import type { v2 } from "@muonhub/shared";

/** Weather moves the pressure of one place by less than this, storms apart. */
const PRESSURE_SPAN_HPA = 30;
const RATE_FACTOR = 2;
const BLOCK = 10;

export type Hint = { kind: "pressure"; span: number } | { kind: "rate"; factor: number } | null;

export function suggestExperiment(minutes: readonly v2.MinuteRecord[]): Hint {
  // Means of 10 minutes, so that counting noise is not taken for a change.
  const pressure: number[] = [];
  const rate: number[] = [];
  for (let i = 0; i + BLOCK <= minutes.length; i += BLOCK) {
    const block = minutes.slice(i, i + BLOCK);
    const p = block.flatMap((m) => (m.pressureHpa === undefined ? [] : [m.pressureHpa]));
    if (p.length > 0) pressure.push(p.reduce((a, b) => a + b, 0) / p.length);
    const live = block.reduce((sum, m) => sum + (m.liveMs ?? 60_000), 0);
    const n = block.reduce((sum, m) => sum + m.n, 0);
    // With fewer than 100 events a factor of two is still noise at a few sigma.
    if (n >= 100) rate.push((n / live) * 60_000);
  }
  const range = (v: readonly number[]): [number, number] => [
    v.reduce((a, b) => Math.min(a, b), Infinity),
    v.reduce((a, b) => Math.max(a, b), -Infinity),
  ];
  if (pressure.length > 1) {
    const [lo, hi] = range(pressure);
    if (hi - lo > PRESSURE_SPAN_HPA) return { kind: "pressure", span: Math.round(hi - lo) };
  }
  if (rate.length > 1) {
    const [lo, hi] = range(rate);
    if (hi / lo > RATE_FACTOR) return { kind: "rate", factor: Math.round((hi / lo) * 10) / 10 };
  }
  return null;
}

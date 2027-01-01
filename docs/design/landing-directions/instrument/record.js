// The simulated records the dial draws. Pure functions; every simulated number of the page comes from here.
import { rng, storm, RATE } from "../shared/kit.js";

export const DAYS = 10;
export const BINS = 1440; // ten minutes each
/** Chance alone moves one detector's ten-minute mean by this fraction: 1/sqrt(N). */
export const SIGMA = 1 / Math.sqrt(RATE * 600);

const LEVELS = 11; // 1, 1, 2, 4 ... 512 detectors
const noise = Array.from({ length: LEVELS }, (_, k) => {
  const r = rng(77 + k);
  return Float32Array.from({ length: BINS }, () => r.normal());
});
const truth = Float32Array.from({ length: BINS }, (_, i) => storm((i / BINS) * DAYS));

/**
 * What `n` equal detectors read together, as the change from their average. Each block of detectors
 * brings its own chance, so the noise falls as 1/sqrt(n). All of them see the same storm: a simplification,
 * since the real size of the drop depends on the place.
 */
export function together(n, out) {
  let left = n, size = 1;
  const parts = [];
  for (let k = 0; k < LEVELS && left > 0; k++) {
    const take = Math.min(left, size);
    parts.push([noise[k], (SIGMA * Math.sqrt(take)) / n]);
    left -= take;
    if (k) size *= 2;
  }
  for (let i = 0; i < BINS; i++) {
    let v = truth[i];
    for (const [z, a] of parts) v += z[i] * a;
    out[i] = v;
  }
  return out;
}

const SLOTS = 80; // three-hour means
/** Five detectors that differ in size, in busy time and in the weather above them. */
const FIVE = [
  { rate: 2.4, dead: 0.09, beta: -0.2, seed: 1 },
  { rate: 4.0, dead: 0.06, beta: -0.17, seed: 2 },
  { rate: 1.7, dead: 0.12, beta: -0.22, seed: 3 },
  { rate: 5.3, dead: 0.08, beta: -0.15, seed: 4 },
  { rate: 3.3, dead: 0.2, beta: -0.19, seed: 5 },
].map((d) => {
  const r = rng(900 + d.seed);
  let front = 0, busy = 0;
  const rows = [];
  for (let i = 0; i < SLOTS; i++) {
    const day = (i / SLOTS) * DAYS;
    front = 0.95 * front + r.normal() * 2.4;
    busy = 0.85 * busy + r.normal() * 0.022;
    const air = 1.6 * Math.cos(((day * 24 - 10) / 12) * 2 * Math.PI) + front; // hPa from its own mean
    const live = 1 - Math.min(0.4, Math.max(0.005, d.dead + busy));
    const real = d.rate * 60 * (1 + storm(day)) * Math.exp((d.beta / 100) * air);
    const minutes = 180, counts = Math.round(real * live * minutes + r.normal() * Math.sqrt(real * live * minutes));
    rows.push({ raw: counts / minutes, live, air });
  }
  return { ...d, rows };
});

/** Counts a minute of each detector after the chosen steps, in the order MuonHub applies them. */
export function five([listening, pressure]) {
  return FIVE.map((d) => {
    const v = d.rows.map((s) => (s.raw / (listening ? s.live : 1)) * (pressure ? Math.exp((-d.beta / 100) * s.air) : 1));
    return { v, mean: v.reduce((a, b) => a + b) / v.length };
  });
}
export { SLOTS };

/** The sample record of the last scenes: one station, hourly. */
export const HOURS = 240;
export const sample = (() => {
  const r = rng(4242);
  return Array.from({ length: HOURS }, (_, h) => {
    const live = 3600 * (0.91 + 0.004 * r.normal());
    const mean = RATE * live * (1 + storm(h / 24));
    return { hour: h, counts: Math.round(mean + Math.sqrt(mean) * r.normal()), live: Math.round(live) };
  });
})();

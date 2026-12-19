/**
 * Event sources for the coincidence page (spec 0095 FR16): local event files (read in the browser,
 * never uploaded) and a synthetic stacked pair from the simulator (demo, labelled synthetic).
 */
import { hostTimeFor, preset, simulate } from "@muonhub/simulator";
import type { EventChannel } from "@muonhub/physics";

/**
 * Event times (ms) from a text file: one event per line; the first numeric field of each line is
 * the time in ms (a header and non-numeric lines are skipped and counted). Sorted ascending.
 */
export function parseEventFile(text: string): { times: number[]; skipped: number } {
  const times: number[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const field = line.split(/[,;\t ]+/).find((f) => f !== "");
    const v = field === undefined ? NaN : Number(field);
    if (Number.isFinite(v)) times.push(v);
    else skipped++;
  }
  times.sort((a, b) => a - b);
  return { times, skipped };
}

/**
 * A synthetic stacked pair (simulator preset `stacked-pair`): host reception times of two devices
 * with a relative USB latency, as software on one machine would see them. Synthetic data only.
 */
export function demoChannels(hours = 1, seed = 1): EventChannel[] {
  const base = preset("stacked-pair", { durationMs: hours * 3_600_000, seed });
  const cfg = {
    ...base,
    devices: base.devices.map((d, i) => ({
      ...d,
      hostLatency: { meanMs: i === 0 ? 3 : 11, jitterMs: 1.5 },
    })),
  };
  const sim = simulate(cfg);
  return sim.devices.map((d) => ({
    id: `demo-${d.id}`,
    times: d.recorded
      .filter((e) => e.delivered)
      .map((e) => hostTimeFor(e.trueMs, d.config, d.renderRng))
      .sort((a, b) => a - b),
  }));
}

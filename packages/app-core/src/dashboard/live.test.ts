import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, readView } from "./chart-view.js";
import { liveWindow } from "./live.js";

describe("live window and chart view (spec 0094)", () => {
  it("counts complete bins only, and keeps the newest events for the scatter", () => {
    const now = 1_000_003_500;
    const ev = (t: number) => ({ t, amplitude: 5 });
    const w = liveWindow(
      [ev(now - 100), ev(1_000_001_000), ev(1_000_000_500), ev(now - 70_000)],
      now,
      60_000,
      2000,
    );
    expect(w.counts).toHaveLength(30);
    expect(w.counts.at(-1)).toBe(2);
    expect(w.counts.reduce((a, b) => a + b, 0)).toBe(2);
    expect(w.events.map((e) => e.t)).toEqual([1_000_000_500, 1_000_001_000, now - 100]);
  });
  it("falls back to the defaults on anything it does not know", () => {
    for (const bad of [null, "{", "3", '{"kind":"pie","hidden":[],"stacked":false}'])
      expect(readView(bad)).toEqual(DEFAULT_VIEW);
    const kept = { hidden: ["live" as const], kind: "bars" as const, stacked: true };
    expect(readView(JSON.stringify(kept))).toEqual(kept);
  });
});

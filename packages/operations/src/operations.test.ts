import { describe, expect, it } from "vitest";
import {
  admit,
  DAY_MS,
  expectedRtdbGrowth,
  limitOf,
  overallStatus,
  statusOf,
  summarize,
  usageOf,
  type Reading,
} from "./index.js";

const T0 = Date.UTC(2026, 11, 1); // 2026-12-01 00:00 UTC
const MB = 1e6;
const at = (days: number, values: Reading["values"]): Reading => ({
  takenAt: T0 + days * DAY_MS,
  values,
});

describe("statusOf", () => {
  it("turns warning at exactly 70 % and critical at exactly 90 %", () => {
    expect(statusOf(0.6999)).toBe("healthy");
    expect(statusOf(0.7)).toBe("warning");
    expect(statusOf(0.9)).toBe("critical");
  });
  it("refuses thresholds out of order", () => {
    expect(() => statusOf(0.5, { warning: 0.9, critical: 0.7 })).toThrow(RangeError);
  });
});

describe("store runway", () => {
  it("projects a steadily growing store to its limit", () => {
    // 100 MB, then +10 MB/day for 10 days → 200 MB; 800 MB left at 10 MB/day = 80 days.
    const readings = [0, 5, 10].map((d) => at(d, { rtdbStorageBytes: 100 * MB + d * 10 * MB }));
    const u = usageOf("rtdbStorageBytes", readings, T0 + 10 * DAY_MS);
    expect(u?.kind).toBe("store");
    if (u?.kind !== "store") return;
    expect(u.growthPerDay).toBeCloseTo(10 * MB, 3);
    expect(u.daysToLimit).toBeCloseTo(80, 6);
    expect(u.fraction).toBeCloseTo(0.2, 12);
    expect(u.trend).toEqual({ readings: 3, from: T0, to: T0 + 10 * DAY_MS });
  });
  it("gives no runway for a flat or shrinking store, and none from one reading", () => {
    const flat = [at(0, { rtdbStorageBytes: 5 * MB }), at(3, { rtdbStorageBytes: 5 * MB })];
    const shrinking = [at(0, { rtdbStorageBytes: 9 * MB }), at(3, { rtdbStorageBytes: 5 * MB })];
    const one = [at(0, { rtdbStorageBytes: 5 * MB })];
    for (const readings of [flat, shrinking, one]) {
      const u = usageOf("rtdbStorageBytes", readings, T0);
      expect(u?.kind === "store" && u.daysToLimit).toBeNull();
    }
    const u = usageOf("rtdbStorageBytes", one, T0);
    expect(u?.kind === "store" && u.growthPerDay).toBeNull();
  });
  it("reports zero days once the limit is reached, and leaves old readings out of the trend", () => {
    const readings = [
      at(0, { rtdbStorageBytes: 0 }), // 40 days before the newest: outside the 30-day window
      at(39, { rtdbStorageBytes: 990 * MB }),
      at(40, { rtdbStorageBytes: 1000 * MB }),
    ];
    const u = usageOf("rtdbStorageBytes", readings, T0 + 40 * DAY_MS);
    if (u?.kind !== "store") throw new Error("expected a store");
    expect(u.daysToLimit).toBe(0);
    expect(u.trend.readings).toBe(2);
    expect(u.growthPerDay).toBeCloseTo(10 * MB, 3);
    expect(u.status).toBe("critical");
  });
  it("ignores readings without the resource and invalid values", () => {
    const readings = [at(0, { firestoreReadsDay: 1 }), at(1, { rtdbStorageBytes: -1 })];
    expect(usageOf("rtdbStorageBytes", readings, T0)).toBeNull();
  });
});

describe("counters", () => {
  it("projects a monthly counter at its average daily rate", () => {
    // 3 GB after 10 days of a 31-day month → 9.3 GB projected (93 % of 10 GB: critical).
    const r = at(10, { rtdbDownloadBytesMonth: 3e9 });
    const u = usageOf("rtdbDownloadBytesMonth", [r], r.takenAt);
    if (u?.kind !== "counter") throw new Error("expected a counter");
    expect(u.current).toBe(true);
    expect(u.projected).toBeCloseTo(9.3e9, 0);
    expect(u.status).toBe("healthy");
    expect(u.projectedStatus).toBe("critical");
    expect(overallStatus([u])).toBe("critical");
  });
  it("makes no projection in the first day of the month", () => {
    const r = at(0.5, { rtdbDownloadBytesMonth: 1e8 });
    const u = usageOf("rtdbDownloadBytesMonth", [r], r.takenAt);
    expect(u?.kind === "counter" && u.projected).toBeNull();
  });
  it("marks a daily counter from another day, or a monthly one from another month, as not current", () => {
    const day = usageOf("firestoreReadsDay", [at(0, { firestoreReadsDay: 40_000 })], T0 + DAY_MS);
    expect(day?.kind === "counter" && day.current).toBe(false);
    expect(day?.status).toBe("warning");
    const month = usageOf(
      "rtdbDownloadBytesMonth",
      [at(20, { rtdbDownloadBytesMonth: 1e9 })],
      Date.UTC(2027, 0, 2),
    );
    expect(month?.kind === "counter" && month.current).toBe(false);
    // A stale projection does not raise the overall status.
    expect(overallStatus(month === null ? [] : [month])).toBe("healthy");
  });
  it("treats connections as a peak", () => {
    const u = usageOf("rtdbConnectionsPeak", [at(0, { rtdbConnectionsPeak: 95 })], T0);
    expect(u?.kind === "counter" && u.period).toBe("peak");
    expect(u?.status).toBe("critical");
  });
});

describe("summarize", () => {
  it("lists only resources with readings, in table order", () => {
    const s = summarize([at(0, { firestoreWritesDay: 10, rtdbStorageBytes: 1 })], T0);
    expect(s.map((u) => u.resource)).toEqual(["rtdbStorageBytes", "firestoreWritesDay"]);
    expect(overallStatus([])).toBeNull();
  });
});

describe("expected load", () => {
  it("is streams × record size × 1440 minutes a day", () => {
    const l = expectedRtdbGrowth(14);
    expect(l.bytesPerDay).toBe(14 * 150 * 1440);
    // ≈ 79 MB per stream-year: the upper end DATA-MODEL declares.
    expect(expectedRtdbGrowth(1).bytesPerYear / MB).toBeCloseTo(78.84, 2);
    expect(() => expectedRtdbGrowth(-1)).toThrow(RangeError);
    expect(() => expectedRtdbGrowth(1, 0)).toThrow(RangeError);
  });
});

describe("admit", () => {
  const limit = limitOf("firestoreWritesDay").limit; // 20 000
  it("allows, warns and denies by the fraction after the operation", () => {
    expect(admit({ resource: "firestoreWritesDay", amount: 100 }, 1000).decision).toBe("allow");
    expect(admit({ resource: "firestoreWritesDay", amount: 0 }, 0.7 * limit).decision).toBe("warn");
    const deny = admit({ resource: "firestoreWritesDay", amount: 1 }, 0.9 * limit - 1);
    expect(deny.decision).toBe("deny");
    expect(deny.reason).toContain("critical");
  });
  it("allows without a reading and says so", () => {
    const r = admit({ resource: "rtdbStorageBytes", amount: 1 }, undefined);
    expect(r).toMatchObject({ decision: "allow", fractionAfter: null });
    expect(r.reason).toContain("unknown");
  });
  it("refuses a negative amount", () => {
    expect(() => admit({ resource: "rtdbStorageBytes", amount: -1 }, 0)).toThrow(RangeError);
  });
});

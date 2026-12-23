import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ExternalDataError,
  HOUR_MS,
  SOURCES,
  detectForbushDecreases,
  donkiGstUrl,
  fetchDonkiGst,
  fetchSwpcKp,
  parseDonkiGst,
  parseGfzKp,
  parseKyotoDst,
  parseNmdbAscii,
  parseSwpcKp,
  relativeToMedian,
  sourceInfo,
  type ExternalPoint,
  type FetchLike,
} from "./index.js";

// Recorded answers of the real services (2026-12-20); the May 2024 storm is the test case.
const fixture = (name: string): string =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
const json = (name: string): unknown => JSON.parse(fixture(name));
const iso = (ms: number): string => new Date(ms).toISOString();

describe("parsers on recorded answers", () => {
  it("reads the SWPC planetary K index (UTC times without a zone)", () => {
    const s = parseSwpcKp(json("swpc-kp-2026-12.json"));
    expect(s).toMatchObject({ source: "swpcKp", key: "Kp", unit: "index" });
    expect(s.points.length).toBeGreaterThan(40);
    expect(iso(s.points[0]!.t)).toBe("2026-12-13T00:00:00.000Z");
    expect(s.points[0]!.v).toBe(0.67);
    expect(s.points.every((p) => p.v >= 0 && p.v <= 9)).toBe(true);
  });

  it("reads GFZ Kp: Kp 9 during the May 2024 storm", () => {
    const s = parseGfzKp(json("gfz-kp-2024-05.json"));
    expect(s.points).toHaveLength(24);
    expect(Math.max(...s.points.map((p) => p.v))).toBe(9);
    expect(s.cadenceMs).toBe(3 * HOUR_MS);
  });

  it("reads DONKI storms with their highest Kp", () => {
    const events = parseDonkiGst(json("donki-gst-2024-05.json"));
    expect(events).toHaveLength(5);
    const big = events.find((e) => iso(e.start).startsWith("2024-05-10"));
    expect(big?.maxKp).toBe(9);
    expect(big?.link).toMatch(/^https:\/\//);
    expect(parseDonkiGst([])).toEqual([]);
  });

  it("reads the NMDB ASCII export, one series per station", () => {
    const [mxco, oulu] = parseNmdbAscii(fixture("nmdb-mxco-oulu-2024-05.txt"));
    expect(mxco?.key).toBe("MXCO");
    expect(oulu?.key).toBe("OULU");
    expect(oulu?.points).toHaveLength(144);
    expect(oulu?.cadenceMs).toBe(HOUR_MS);
    expect(oulu?.points[0]).toEqual({ t: Date.UTC(2024, 4, 8), v: 98.894 });
  });

  it("reads the Kyoto Dst table, touching negative values included", () => {
    const s = parseKyotoDst(fixture("kyoto-dst-2024-05.txt"));
    expect(s.points).toHaveLength(31 * 24);
    const min = s.points.reduce((a, b) => (b.v < a.v ? b : a));
    expect(min.v).toBe(-406);
    expect(iso(min.t)).toBe("2024-05-11T02:00:00.000Z"); // column 3 = 02–03 UT
    // Row 10 prints "66 -33-131-157": three values, not one.
    const at = (h: number) => s.points.find((p) => p.t === Date.UTC(2024, 4, 10, h))?.v;
    expect([at(17), at(18), at(19), at(20)]).toEqual([66, -33, -131, -157]);
  });

  it("leaves missing values out and counts them", () => {
    const nmdb = "   AAAA BBBB\n2024-01-01 00:00:00;10.0;null\n2024-01-01 01:00:00;11.0;   5\n";
    const [a, b] = parseNmdbAscii(nmdb);
    expect(a?.points).toHaveLength(2);
    expect(b?.points).toEqual([{ t: Date.UTC(2024, 0, 1, 1), v: 5 }]);
    expect(b?.skipped).toBe(1);
    const dst = `JANUARY 2024\n 1${" 9999".repeat(23)}   -5\n`;
    expect(parseKyotoDst(dst).skipped).toBe(23);
    // As the current month is printed: hours still to come touch, also after a negative value.
    const month = ` 1  -5 -12-123${"9999".repeat(21)}\n`;
    const current = parseKyotoDst(`JANUARY 2024\n${month}`);
    expect(current.points.map((p) => p.v)).toEqual([-5, -12, -123]);
    expect(current.skipped).toBe(21);
    expect(
      parseGfzKp({ Kp: [-1, 3], datetime: ["2024-01-01T00:00:00Z", "2024-01-01T03:00:00Z"] }),
    ).toMatchObject({ skipped: 1, points: [{ v: 3 }] });
    expect(
      parseSwpcKp([
        { time_tag: "2024-01-01T00:00:00", Kp: null },
        { time_tag: "2024-01-01T03:00:00", Kp: 2 },
      ]).skipped,
    ).toBe(1);
  });

  it("refuses what the source does not publish, never coercing it", () => {
    const refused = (f: () => unknown, code: string) =>
      expect(f).toThrow(expect.objectContaining({ name: "ExternalDataError", code }));
    refused(() => parseSwpcKp([{ time_tag: "2024-01-01T00:00:00", Kp: "3" }]), "unexpected-shape");
    refused(() => parseSwpcKp([]), "unexpected-shape");
    refused(() => parseSwpcKp([{ time_tag: "nope", Kp: 1 }]), "unexpected-shape");
    refused(
      () => parseGfzKp({ Kp: [1, 2], datetime: ["2024-01-01T00:00:00Z"] }),
      "unexpected-shape",
    );
    refused(() => parseDonkiGst({ gstID: "x" }), "unexpected-shape");
    refused(() => parseNmdbAscii("2024-01-01 00:00:00;1\n"), "unexpected-shape");
    refused(() => parseNmdbAscii("AAAA\n<html>\n"), "unexpected-shape");
    refused(() => parseNmdbAscii("AAAA BBBB\n2024-01-01 00:00:00;1\n"), "unexpected-shape");
    refused(() => parseNmdbAscii("AAAA\n2024-01-01 00:00:00;null\n"), "empty");
    // One station switched off does not take the others with it.
    const some = parseNmdbAscii("AAAA BBBB\n2024-01-01 00:00:00;null;5\n");
    expect(some.map((s) => [s.key, s.points.length, s.skipped])).toEqual([
      ["BBBB", 1, 0],
      ["AAAA", 0, 1],
    ]);
    refused(() => parseKyotoDst(" 1  -5\n"), "unexpected-shape");
    refused(() => parseKyotoDst("MAY 2024\n 1  -5  -6\n"), "unexpected-shape");
    refused(() => parseNmdbAscii("x".repeat(5_000_001)), "too-large");
    refused(() => parseKyotoDst("x".repeat(5_000_001)), "too-large");
  });
});

describe("fetch of the CORS-open sources", () => {
  const answering =
    (body: string, ok = true, status = 200): FetchLike =>
    async () => ({ ok, status, text: async () => body });

  it("fetches and parses SWPC Kp and DONKI storms", async () => {
    const kp = await fetchSwpcKp(answering(fixture("swpc-kp-2026-12.json")));
    expect(kp.points.length).toBeGreaterThan(40);
    const storms = await fetchDonkiGst(0, 1, answering(fixture("donki-gst-2024-05.json")));
    expect(storms).toHaveLength(5);
  });

  it("reports HTTP errors, non-JSON and oversized answers", async () => {
    await expect(fetchSwpcKp(answering("", false, 503))).rejects.toMatchObject({ code: "http" });
    await expect(fetchSwpcKp(answering("<html>"))).rejects.toMatchObject({
      code: "unexpected-shape",
    });
    await expect(fetchSwpcKp(answering(" ".repeat(5_000_001)))).rejects.toMatchObject({
      code: "too-large",
    });
  });

  it("builds the DONKI address with the day range and an escaped key", () => {
    expect(donkiGstUrl(Date.UTC(2024, 4, 1), Date.UTC(2024, 4, 31), "a&b")).toBe(
      "https://api.nasa.gov/DONKI/GST?startDate=2024-05-01&endDate=2024-05-31&api_key=a%26b",
    );
    expect(donkiGstUrl(0, 0)).toContain("api_key=DEMO_KEY");
  });
});

describe("Forbush-decrease detector", () => {
  it("finds the May 2024 decrease in both neutron monitors, deeper at high latitude", () => {
    const [mxco, oulu] = parseNmdbAscii(fixture("nmdb-mxco-oulu-2024-05.txt"));
    const [fo] = detectForbushDecreases(oulu!.points);
    const [fm] = detectForbushDecreases(mxco!.points);
    // Shock arrival ≈ 17 UT on 10 May; both cross the 3 % line that evening.
    expect(iso(fo!.crossing)).toBe("2024-05-10T21:00:00.000Z");
    expect(iso(fm!.crossing)).toBe("2024-05-10T22:00:00.000Z");
    expect(fo!.depthPct).toBeCloseTo(10.44, 1);
    expect(fm!.depthPct).toBeCloseTo(7.46, 1);
    expect(fo!.depthPct).toBeGreaterThan(fm!.depthPct); // lower cutoff rigidity, larger decrease
    expect(fo!.halfRecovery).toBeGreaterThan(fo!.minimumAt);
  });

  const hourly = (values: readonly number[]): ExternalPoint[] =>
    values.map((v, i) => ({ t: i * HOUR_MS, v }));

  it("is deterministic on a synthetic dip and ignores noise below the threshold", () => {
    const flat = Array.from({ length: 48 }, (_, i) => 100 + (i % 2 === 0 ? 1 : -1));
    const dip = [96, 92, 90, 91, 93, 95, 97, 99, 100, 100];
    const series = hourly([...flat, ...dip, ...flat]);
    const a = detectForbushDecreases(series);
    expect(a).toEqual(detectForbushDecreases([...series].reverse()));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ crossing: 48 * HOUR_MS, minimumAt: 50 * HOUR_MS, minimum: 90 });
    expect(a[0]!.depthPct).toBeCloseTo(10, 6);
    expect(a[0]!.halfRecovery).toBe(53 * HOUR_MS); // 95 ≥ 100·(1 − 0.05)
    expect(detectForbushDecreases(hourly(flat))).toEqual([]);
    expect(detectForbushDecreases(series, { thresholdPct: 20 })).toEqual([]);
  });

  it("needs half a baseline window, and reports a decrease that never recovers", () => {
    expect(detectForbushDecreases(hourly([100, 50, 50]))).toEqual([]);
    expect(detectForbushDecreases(hourly([1, 2]))).toEqual([]);
    const never = detectForbushDecreases(hourly([...Array(30).fill(100), 80, 80, 80]));
    expect(never).toHaveLength(1);
    expect(never[0]!.halfRecovery).toBeUndefined();
    const twoEvents = hourly([
      ...Array(30).fill(100),
      90,
      ...Array(90).fill(80),
      ...Array(30).fill(100),
    ]);
    expect(detectForbushDecreases(twoEvents, { baselineHours: 12 }).length).toBeGreaterThanOrEqual(
      1,
    );
    expect(() => detectForbushDecreases([], { thresholdPct: 0 })).toThrow(RangeError);
  });

  it("expresses a series as % from its median", () => {
    relativeToMedian(hourly([90, 100, 110])).forEach((p, i) =>
      expect(p.v).toBeCloseTo([-10, 0, 10][i]!, 12),
    );
    expect(relativeToMedian([])).toEqual([]);
    expect(relativeToMedian(hourly([0, 0, 5]))).toEqual([]);
  });

  it("finds nothing in counting noise, nor in an instrument that stops", () => {
    let seed = 1;
    const uniform = (): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    const normal = (): number =>
      Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
    let found = 0;
    for (let trial = 0; trial < 200; trial++) {
      // 30 days of a steady 2.4 s⁻¹: one hour scatters 1.08 %.
      const points = Array.from({ length: 720 }, (_, i) => {
        const n = 8640 + Math.sqrt(8640) * normal();
        return { t: i * HOUR_MS, v: n / 3600, sigma: Math.sqrt(n) / 3600 };
      });
      found += detectForbushDecreases(points, { thresholdPct: 1 }).length;
    }
    expect(found).toBe(0);
    const glitch = hourly([...Array(40).fill(100), 0, 0, 0, 0, NaN, 40, ...Array(40).fill(100)]);
    expect(detectForbushDecreases(glitch)).toEqual([]);
  });

  it("finds a real 5 % decrease of a small detector, and stays fast on minutes", () => {
    const points = Array.from({ length: 200 }, (_, i) => {
      const v = 2.4 * (i >= 100 && i < 130 ? 0.95 : 1);
      return { t: i * HOUR_MS, v, sigma: Math.sqrt(v * 3600) / 3600 };
    });
    expect(detectForbushDecreases(points, { thresholdPct: 1 })).toMatchObject([
      { crossing: 100 * HOUR_MS },
    ]);
    const minutes = Array.from({ length: 30 * 1440 }, (_, i) => ({
      t: i * 60_000,
      v: 100 + (i % 7),
    }));
    const start = performance.now();
    expect(detectForbushDecreases(minutes)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(5000); // it took 56 s
  });
});

describe("source catalogue", () => {
  it("says which sources a browser may fetch and cites each one", () => {
    expect(SOURCES.filter((s) => s.browser).map((s) => s.id)).toEqual(["swpcKp", "donkiGst"]);
    expect(SOURCES.every((s) => s.citation.length > 20 && s.homepage.startsWith("https://"))).toBe(
      true,
    );
    expect(sourceInfo("nmdb").browser).toBe(false);
    expect(() => sourceInfo("nope" as never)).toThrow(RangeError);
    expect(new ExternalDataError("http", "x")).toBeInstanceOf(Error);
  });
});

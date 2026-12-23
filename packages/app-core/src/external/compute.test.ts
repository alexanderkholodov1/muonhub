import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { muonRate, pairByTime, readExternalFile } from "./compute.js";

// The recorded answers live with the package that parses them.
const fixture = (name: string): string =>
  readFileSync(join(process.cwd(), "../external-data/fixtures", name), "utf8");
const MINUTE = 60_000;
const HOUR = 3_600_000;

describe("external-data helpers", () => {
  it("recognises each source's file, a saved HTML page included", () => {
    expect(readExternalFile(fixture("gfz-kp-2024-05.json")).series[0]?.source).toBe("gfzKp");
    expect(readExternalFile(fixture("swpc-kp-2026-12.json")).series[0]?.source).toBe("swpcKp");
    expect(readExternalFile(fixture("donki-gst-2024-05.json")).events).toHaveLength(5);
    expect(readExternalFile(fixture("kyoto-dst-2024-05.txt")).series[0]?.key).toBe("Dst");
    const page = `<html><body><pre><code>${fixture("nmdb-mxco-oulu-2024-05.txt")}</code></pre></body></html>`;
    expect(readExternalFile(page).series.map((s) => s.key)).toEqual(["MXCO", "OULU"]);
    expect(() => readExternalFile("{nope")).toThrow(
      expect.objectContaining({ code: "unexpected-shape" }),
    );
  });

  it("bins minutes into a rate per live second and pairs by time", () => {
    const minutes = Array.from({ length: 120 }, (_, i) => ({ ts: i * MINUTE, n: 60 }));
    const rate = muonRate(minutes, 0, 2 * HOUR, HOUR);
    expect(rate).toEqual([
      { t: 0, v: 1, sigma: 1 / 60 },
      { t: HOUR, v: 1, sigma: 1 / 60 },
    ]);
    expect(muonRate([], 0, HOUR, HOUR)).toEqual([]);
    expect(muonRate(minutes.slice(0, 20), 0, HOUR, HOUR)).toEqual([]); // under half the hour
    expect(pairByTime(rate, [{ t: HOUR, v: 5 }])).toEqual({ starts: [HOUR], x: [1], y: [5] });
  });
});

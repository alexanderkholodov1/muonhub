import { describe, expect, it } from "vitest";
import { binSeries } from "./align.js";
import { cardToCsvComments, makeCard, tableToCsv } from "./card.js";
import { provenance } from "./provenance.js";
import { binZScores, qualityStats, rollingStats } from "./quality.js";

const M = 60_000;

describe("quality", () => {
  it("dead-time % only over measured minutes; coverage over the range", () => {
    const q = qualityStats(
      [
        { ts: 0, n: 1, liveMs: 54_000 },
        { ts: M, n: 1, liveMs: 60_000 },
        { ts: 2 * M, n: 1 },
        { ts: 2 * M, n: 1 },
        { ts: 99 * M, n: 1 },
      ],
      0,
      4 * M,
    );
    expect(q.minutes).toBe(3);
    expect(q.coverage).toBeCloseTo(0.75, 12);
    expect(q.measuredMinutes).toBe(2);
    expect(q.deadTimePercent).toBeCloseTo(5, 12);
    expect(qualityStats([{ ts: 0, n: 1 }], 0, M).deadTimePercent).toBeUndefined();
    expect(() => qualityStats([], 1, 1)).toThrow(RangeError);
  });

  it("z-scores against the own mean rate", () => {
    const bins = binSeries(
      [
        { ts: 0, n: 100, liveMs: 60_000 },
        { ts: M, n: 100, liveMs: 60_000 },
        { ts: 2 * M, n: 160, liveMs: 60_000 },
      ],
      { fromTs: 0, toTs: 3 * M, binMs: M },
    ).filter((b) => b !== undefined);
    const z = binZScores(bins);
    expect(z.meanRate).toBeCloseTo(2, 12);
    expect(z.maxAbs?.z).toBeCloseTo(40 / Math.sqrt(120), 12);
    expect(binZScores([]).points).toHaveLength(0);
    const r = rollingStats(bins, M, 2);
    expect(r[0]?.sd).toBeUndefined();
    expect(r[2]?.n).toBe(2);
    expect(r[2]?.mean).toBeCloseTo(130 / 60, 12);
    expect(() => rollingStats(bins, M, 0)).toThrow(RangeError);
  });
});

describe("parameter card", () => {
  it("lists inputs, parameters and de-duplicated functions; CSV keeps absent cells empty", () => {
    const card = makeCard({
      kind: "compare",
      inputs: [
        { streamId: "s1", viewId: "raw", fromTs: 0, toTs: M },
        { streamId: "s2", viewId: "v", viewVersion: 2, fromTs: 0, toTs: M },
      ],
      parameters: { binMs: M },
      provenances: [provenance("a", {}), provenance("a", {}), provenance("b", {})],
      createdAt: 0,
      build: "v6.0.0-1-gabc",
    });
    expect(card.code.functions).toEqual(
      ["a@2.0.0", "b@2.0.0"].map((f) => f.replace("2.0.0", card.code.physicsVersion)),
    );
    const head = cardToCsvComments(card);
    expect(head).toContain("# input: stream=s2 view=v v2");
    expect(head).toContain("build v6.0.0-1-gabc");
    const csv = tableToCsv(
      card,
      ["t", "v", "note"],
      [
        [1, undefined, 'a,"b"'],
        [2, 3, null],
      ],
    );
    expect(csv).toContain('1,,"a,""b"""');
    expect(csv).toContain("2,3,\n");
    expect(
      cardToCsvComments(
        makeCard({ kind: "k", inputs: [], parameters: {}, provenances: [], createdAt: 0 }),
      ),
    ).not.toContain("build");
  });
});

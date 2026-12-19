import { describe, expect, it } from "vitest";
import { binIndex } from "./acceptance.js";
import {
  buildEvents,
  classifyEvent,
  clusterHits,
  DEFAULT_RECONSTRUCTION,
  fitTrack,
  groupHits,
  shiftStation,
  sortHits,
  tallyEvents,
  type Hit,
} from "./events.js";
import { defaultChannelMap, plannedMuograph, type TelescopeGeometry } from "./geometry.js";

const g = plannedMuograph();
/** Channel of (station, axis, strip) in the default map. */
const ch = (s: number, axis: "x" | "y", i: number): number => s * 10 + (axis === "x" ? 0 : 5) + i;
const hit = (s: number, axis: "x" | "y", i: number, t: number, amp = 400): Hit => ({
  channel: ch(s, axis, i),
  tUs: t,
  amplitude: amp,
});

describe("event building (FR2)", () => {
  it("groups hits with a start-anchored window", () => {
    const groups = groupHits(
      [hit(0, "x", 0, 0), hit(0, "y", 0, 1), hit(1, "x", 0, 2.5), hit(1, "y", 0, 3)],
      1,
    );
    expect(groups.map((x) => x.length)).toEqual([2, 2]);
    expect(groupHits([], 1)).toEqual([]);
  });

  it("clusters adjacent strips; the leading strip has the largest amplitude", () => {
    const c = clusterHits(g, [
      hit(0, "x", 1, 0, 100),
      hit(0, "x", 2, 0, 300),
      hit(0, "x", 4, 0),
      { channel: 99, tUs: 0, amplitude: 1 },
    ]);
    const xs = c.filter((k) => k.axis === "x").sort((a, b) => a.leading - b.leading);
    expect(xs).toHaveLength(2);
    expect(xs[0]!.strips).toEqual([1, 2]);
    expect(xs[0]!.leading).toBe(2);
    expect(xs[1]!.strips).toEqual([4]);
  });

  it("a clean two-station event is a track with the right bin and direction", () => {
    const e = classifyEvent(g, [
      hit(0, "x", 1, 0),
      hit(0, "y", 3, 0),
      hit(1, "x", 2, 0),
      hit(1, "y", 1, 0),
    ]);
    expect(e.kind).toBe("track");
    expect(e.track!.di).toBe(1);
    expect(e.track!.dj).toBe(-2);
    expect(e.track!.bin).toBe(binIndex(g, 1, -2));
    // Vertical pointing: zenith = atan(√(5² + 10²)/50).
    expect(e.track!.zenithDeg).toBeCloseTo((Math.atan(Math.hypot(5, 10) / 50) * 180) / Math.PI, 10);
  });

  it("classes: incomplete, ambiguous, wide cluster; crosstalk pair accepted", () => {
    expect(classifyEvent(g, [hit(0, "x", 1, 0), hit(0, "y", 1, 0), hit(1, "x", 1, 0)]).kind).toBe(
      "incomplete",
    );
    expect(
      classifyEvent(g, [
        hit(0, "x", 1, 0),
        hit(0, "x", 3, 0),
        hit(0, "y", 1, 0),
        hit(1, "x", 1, 0),
        hit(1, "y", 1, 0),
      ]).kind,
    ).toBe("ambiguous");
    expect(
      classifyEvent(g, [
        hit(0, "x", 1, 0),
        hit(0, "x", 2, 0),
        hit(0, "x", 3, 0),
        hit(0, "y", 1, 0),
        hit(1, "x", 1, 0),
        hit(1, "y", 1, 0),
      ]).kind,
    ).toBe("wideCluster");
    const ct = classifyEvent(g, [
      hit(0, "x", 1, 0, 400),
      hit(0, "x", 2, 0, 90),
      hit(0, "y", 1, 0),
      hit(1, "x", 1, 0),
      hit(1, "y", 1, 0),
    ]);
    expect(ct.kind).toBe("track");
    expect(ct.track!.di).toBe(0);
  });

  it("three stations: residual check and bestChi2 resolution of an ambiguous station", () => {
    const g3: TelescopeGeometry = {
      ...g,
      stationZCm: [0, 25, 50],
      channelMap: defaultChannelMap(3, 5, 5),
    };
    const straight = [
      hit(0, "x", 0, 0),
      hit(0, "y", 2, 0),
      hit(1, "x", 1, 0),
      hit(1, "y", 2, 0),
      hit(2, "x", 2, 0),
      hit(2, "y", 2, 0),
    ];
    expect(classifyEvent(g3, straight).kind).toBe("track");
    const kinked = [
      hit(0, "x", 0, 0),
      hit(0, "y", 2, 0),
      hit(1, "x", 4, 0),
      hit(1, "y", 2, 0),
      hit(2, "x", 0, 0),
      hit(2, "y", 2, 0),
    ];
    expect(classifyEvent(g3, kinked).kind).toBe("ambiguous");
    const amb = [...straight, hit(1, "x", 4, 0)];
    expect(classifyEvent(g3, amb).kind).toBe("ambiguous");
    const resolved = classifyEvent(g3, amb, { ...DEFAULT_RECONSTRUCTION, ambiguity: "bestChi2" });
    expect(resolved.kind).toBe("track");
    expect(resolved.track!.strips[1]).toEqual([1, 2]);
    expect(
      fitTrack(g3, [
        [0, 2],
        [1, 2],
        [2, 2],
      ]).chi2,
    ).toBeCloseTo(0, 12);
  });

  it("tally counts classes, station singles and bins; shifting a station moves its hits", () => {
    const hits = sortHits([
      hit(1, "x", 2, 0),
      hit(1, "y", 2, 0),
      hit(0, "x", 2, 0.5),
      hit(0, "y", 2, 0.5),
      hit(0, "x", 0, 100),
      hit(0, "y", 0, 100),
    ]);
    const t = tallyEvents(g, buildEvents(g, hits));
    expect(t.track).toBe(1);
    expect(t.incomplete).toBe(1);
    expect(t.stationSingles).toEqual([2, 1]);
    expect(t.binCounts[40]).toBe(1);
    const shifted = shiftStation(g, hits, 1, 1000);
    expect(tallyEvents(g, buildEvents(g, shifted)).track).toBe(0);
  });
});

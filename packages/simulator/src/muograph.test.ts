import { describe, expect, it } from "vitest";
import { blockTarget, buildEvents, tallyEvents, type Hit } from "@muonhub/muography";
import {
  createVirtualMuograph,
  MUOGRAPH_HEADER,
  renderMuographLines,
  simulateMuograph,
} from "./muograph.js";
import { SYNTHETIC_COMMENT } from "./line-source.js";

const START = Date.UTC(2026, 0, 1);

/** Parse the assumed format back into hits, unwrapping the 32-bit clock. */
function parse(lines: readonly string[]): Hit[] {
  const out: Hit[] = [];
  let offset = 0;
  let last = -1;
  for (const l of lines) {
    if (l.startsWith("#")) continue;
    const [t, ch, adc] = l.split("\t").map(Number);
    if (last >= 0 && t! < last) offset += 2 ** 32;
    last = t!;
    out.push({ tUs: t! + offset, channel: ch!, amplitude: adc! });
  }
  return out;
}

describe("virtual muograph (simulator tier 2)", () => {
  it("is deterministic and renders the assumed line format", () => {
    const a = simulateMuograph({ seed: 7, startMs: START, durationS: 60 });
    const b = simulateMuograph({ seed: 7, startMs: START, durationS: 60 });
    expect(a.lines.map((l) => l.text)).toEqual(b.lines.map((l) => l.text));
    expect(a.synthetic).toBe(true);
    expect(a.lines[0]!.text).toMatch(/^\d+\t\d+\t\d+$/);
    const bytes = renderMuographLines(a, START);
    const text = new TextDecoder().decode(bytes[1]!.bytes);
    expect(new TextDecoder().decode(bytes[0]!.bytes).trim()).toBe(SYNTHETIC_COMMENT);
    expect(text.trim()).toBe(MUOGRAPH_HEADER);
    // Host times never go backwards.
    for (let i = 1; i < bytes.length; i++)
      expect(bytes[i]!.hostReceivedAtMs).toBeGreaterThanOrEqual(bytes[i - 1]!.hostReceivedAtMs);
  });

  it("the device clock wraps at 32 bits and parsing recovers the hits and tracks", () => {
    const sim = simulateMuograph({
      seed: 3,
      startMs: START,
      durationS: 600,
      clockStartUs: 2 ** 32 - 200_000_000,
      noiseRateHz: 2,
    });
    const ticks = sim.lines.map((l) => Number(l.text.split("\t")[0]));
    expect(ticks.some((t, i) => i > 0 && t < ticks[i - 1]!)).toBe(true);
    const hits = parse(sim.lines.map((l) => l.text));
    expect(hits).toHaveLength(sim.hits.length);
    const g = sim.geometry;
    const fromLines = tallyEvents(g, buildEvents(g, hits));
    const direct = tallyEvents(g, buildEvents(g, [...sim.hits]));
    expect(fromLines.track).toBe(direct.track);
    expect(fromLines.track).toBe(sim.truth.geometricBins.reduce((x, y) => x + y, 0));
  });

  it("a planted target reduces the tracks in its bins", () => {
    const open = simulateMuograph({ seed: 1, startMs: START, durationS: 900 });
    const target = simulateMuograph({
      seed: 1,
      startMs: START,
      durationS: 900,
      target: blockTarget([-0.05, 0.05], [-0.05, 0.05], 3000, 0),
    });
    expect(target.truth.absorbed).toBeGreaterThan(0);
    expect(target.truth.survivingBins[40]!).toBeLessThan(open.truth.survivingBins[40]! * 0.7);
  });

  it("works as a line source, fast or paced", async () => {
    const src = createVirtualMuograph({ seed: 2, startMs: START, durationS: 5 });
    let n = 0;
    for await (const line of src) n += line.bytes.length > 0 ? 1 : 0;
    expect(n).toBeGreaterThan(2);
    let now = 0;
    const paced = createVirtualMuograph(
      { seed: 2, startMs: START, durationS: 2 },
      { speed: 1000, nowMs: () => now, sleep: (ms) => ((now += ms), Promise.resolve()) },
    );
    let m = 0;
    for await (const line of paced) {
      expect(line.bytes.length).toBeGreaterThan(0);
      m++;
      if (m === 3) await paced.close();
    }
    expect(m).toBe(3);
  });
});

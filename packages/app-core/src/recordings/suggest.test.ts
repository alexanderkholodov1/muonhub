import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { suggestExperiment } from "./suggest.js";

const T0 = 1_790_000_040_000;
const minutes = (f: (i: number) => { n: number; pressureHpa?: number }): v2.MinuteRecord[] =>
  Array.from({ length: 120 }, (_, i) => ({
    schemaVersion: 2,
    ts: T0 + i * 60_000,
    sessionId: "s",
    liveSource: "nominal",
    quality: { eventIdGaps: 0, clockAnomalies: 0 },
    ...f(i),
  }));

describe("suggestExperiment (spec 0110 FR4)", () => {
  it("says nothing of a detector at rest, noise included", () => {
    expect(
      suggestExperiment(minutes((i) => ({ n: 40 + (i % 13), pressureHpa: 728 + (i % 4) }))),
    ).toBeNull();
    expect(suggestExperiment(minutes((i) => ({ n: i % 3 })))).toBeNull();
  });
  it("notices a change of altitude, and a change of rate", () => {
    expect(suggestExperiment(minutes((i) => ({ n: 40, pressureHpa: i < 60 ? 728 : 780 })))).toEqual(
      { kind: "pressure", span: 52 },
    );
    expect(suggestExperiment(minutes((i) => ({ n: i < 60 ? 40 : 100 })))).toEqual({
      kind: "rate",
      factor: 2.5,
    });
  });
});

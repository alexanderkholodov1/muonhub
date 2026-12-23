import { describe, expect, it } from "vitest";
import { readExperiment } from "./experiment.js";

const text = (over: object = {}) => ({
  description: " Flight ",
  startedAt: "",
  endedAt: "",
  route: "",
  ...over,
});

describe("what a person typed about an experiment", () => {
  it("reads the times and the route, and leaves out what was not given", () => {
    expect(readExperiment(text())).toEqual({ experiment: { description: "Flight" } });
    expect(
      readExperiment(
        text({
          startedAt: "2026-12-01T10:00Z",
          endedAt: "2026-12-01T12:00Z",
          route: "0, -78, 2400\n\n4,-74,11000",
        }),
      ),
    ).toEqual({
      experiment: {
        description: "Flight",
        startedAt: Date.UTC(2026, 11, 1, 10),
        endedAt: Date.UTC(2026, 11, 1, 12),
        route: [
          { lat: 0, lon: -78, altitudeM: 2400 },
          { lat: 4, lon: -74, altitudeM: 11_000 },
        ],
      },
    });
  });

  it("says what is wrong, and in which line", () => {
    const times = { startedAt: "2026-12-02T10:00Z", endedAt: "2026-12-01T10:00Z" };
    expect(readExperiment(text(times))).toEqual({ problem: "endBeforeStart" });
    expect(readExperiment(text({ route: "0, -78, 2400" }))).toEqual({ problem: "routeCount" });
    for (const bad of ["4, ,1", "91,0,0", "1,2", "a,b,c"])
      expect(readExperiment(text({ route: `0, -78, 2400\n${bad}` }))).toEqual({
        problem: "routeInvalid",
        line: 2,
      });
  });
});

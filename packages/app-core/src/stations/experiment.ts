/** What a person typed about an experiment (spec 0110), read into the contract. */
import type { v2 } from "@muonhub/shared";

export interface ExperimentText {
  readonly description: string;
  /** Date and time as a `datetime-local` field gives it; empty when not given. */
  readonly startedAt: string;
  readonly endedAt: string;
  /** One point per line: latitude, longitude, altitude in metres. */
  readonly route: string;
}

export type ExperimentRead =
  | { readonly experiment: v2.Experiment }
  | { readonly problem: "endBeforeStart" | "routeCount" }
  | { readonly problem: "routeInvalid"; readonly line: number };

const time = (value: string): number | undefined => {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : ms;
};

export function readExperiment(text: ExperimentText): ExperimentRead {
  const startedAt = time(text.startedAt);
  const endedAt = time(text.endedAt);
  if (startedAt !== undefined && endedAt !== undefined && endedAt < startedAt)
    return { problem: "endBeforeStart" };
  const route: NonNullable<v2.Experiment["route"]> = [];
  for (const [i, line] of text.route.split(/\r?\n/).entries()) {
    if (line.trim() === "") continue;
    const cells = line.split(",").map((c) => c.trim());
    const [lat, lon, altitudeM] = cells.map(Number);
    if (
      cells.length !== 3 ||
      cells.includes("") ||
      lat === undefined ||
      lon === undefined ||
      altitudeM === undefined ||
      !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && altitudeM >= -500 && altitudeM <= 20_000)
    )
      return { problem: "routeInvalid", line: i + 1 };
    route.push({ lat, lon, altitudeM });
  }
  if (route.length === 1 || route.length > 100) return { problem: "routeCount" };
  return {
    experiment: {
      description: text.description.trim(),
      ...(startedAt === undefined ? {} : { startedAt }),
      ...(endedAt === undefined ? {} : { endedAt }),
      ...(route.length === 0 ? {} : { route }),
    },
  };
}

import type { v2 as dp } from "@muonhub/data-provider";
import {
  learnRate,
  simultaneousDeviations,
  type HourlyRate,
  type LearnedRate,
  type LearnHour,
  type SimultaneousResult,
} from "@muonhub/physics";
import type { v2 } from "@muonhub/shared";
import { DAY_MS, lastHours, readHourEntries, type StreamOption } from "../science/data.js";

/** Both proofs of concept read this much. */
export const SPAN_DAYS = 90;

/** Hours with at least half their minutes, as rates per second of live time. */
export function hourlyRates(hours: readonly v2.HourEntry[]): HourlyRate[] {
  return hours
    .filter((h) => h.completeMinutes >= 30 && h.n > 0)
    .map((h) => {
      const live = (h.liveMs ?? h.completeMinutes * 60_000) / 1000;
      return { hourStart: h.hourStart, rate: h.n / live, sigma: Math.sqrt(h.n) / live };
    });
}

export function learnHours(hours: readonly v2.HourEntry[]): LearnHour[] {
  const at = new Map(hours.map((h) => [h.hourStart, h]));
  return hourlyRates(hours).flatMap((r) => {
    const h = at.get(r.hourStart);
    return h?.pressureHpa === undefined || h.temperatureC === undefined
      ? []
      : [{ ...r, pressureHpa: h.pressureHpa, temperatureC: h.temperatureC }];
  });
}

const lastSpan = (
  provider: dp.DataProviderV2,
  streamId: string,
  now: number,
): Promise<v2.HourEntry[]> => {
  const { fromTs, toTs } = lastHours(SPAN_DAYS * DAY_MS, now);
  return readHourEntries(provider, streamId, fromTs, toTs);
};

/** Hours in which the stations of the chosen streams moved together; streams of one station count as one. */
export async function findTogether(
  provider: dp.DataProviderV2,
  streams: readonly StreamOption[],
  now: number,
): Promise<SimultaneousResult> {
  const stations = [...new Set(streams.map((s) => s.stationId))];
  return simultaneousDeviations(
    await Promise.all(
      stations.map((id) =>
        Promise.all(
          streams
            .filter((s) => s.stationId === id)
            .map(async (s) => hourlyRates(await lastSpan(provider, s.streamId, now))),
        ),
      ),
    ),
  );
}

export async function learnStreamRate(
  provider: dp.DataProviderV2,
  streamId: string,
  now: number,
): Promise<LearnedRate> {
  return learnRate(learnHours(await lastSpan(provider, streamId, now)));
}

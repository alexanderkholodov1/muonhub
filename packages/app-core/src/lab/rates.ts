import type { HourlyRate, LearnHour } from "@muonhub/physics";
import type { v2 } from "@muonhub/shared";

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

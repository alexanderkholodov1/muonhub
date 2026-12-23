/** How long the space of a person lasts, and when to say it is short (spec 0108 FR4, FR5). */
import type { v2 as dp } from "@muonhub/data-provider";
import { DAY_MS, sizeOf } from "./pieces.js";

const NEAR = 0.8;
const NEAR_DAYS = 7;

export function spaceLevel(
  bytes: number,
  limit: number,
  days: number | null,
): "full" | "near" | null {
  // One piece is about 0.7 MB: with less room than that the next one does not fit.
  if (bytes + 1_000_000 > limit) return "full";
  if (bytes > limit * NEAR || (days !== null && days < NEAR_DAYS)) return "near";
  return null;
}

/** The space used, and the days left at the pace of the last week; null when nothing was recorded in it. */
export async function readSpace(
  provider: Pick<dp.DataProviderV2, "getStorageOverview" | "listStreams" | "listRawPieces">,
  now: number,
) {
  const overview = await provider.getStorageOverview();
  const recent = await Promise.all(
    overview.stations.map(async ({ stationId }) => {
      const streams = (await provider.listStreams(stationId)).items;
      return Promise.all(
        streams.map((s) => provider.listRawPieces(s.id, { fromTs: now - 7 * DAY_MS })),
      );
    }),
  );
  const pieces = recent.flat().flatMap((r) => r.items);
  const start = pieces.reduce((min, p) => Math.min(min, p.fromTs), now);
  const perDay = sizeOf(pieces) / Math.max(1, (now - start) / DAY_MS);
  const left = Math.max(0, overview.limitBytes - overview.bytes);
  return { ...overview, days: perDay > 0 ? Math.floor(left / perDay) : null };
}

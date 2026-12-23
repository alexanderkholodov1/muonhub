"use client";

/**
 * Reads every page of a ranged query (sampled minutes, seismic events, particle minutes) for a
 * fixed range, with visible loading and error states (spec 0097 FR12).
 */
import { readAllPages, type RangeReader } from "@muonhub/app-core/seismic/pages";
import { useResource, type Resource } from "@/lib/data/useResource";

export function useRange<T>(
  key: string | null,
  read: RangeReader<T>,
  fromTs: number,
  toTs: number,
): Resource<T[]> {
  return useResource(key === null ? null : `${key}:${fromTs}:${toTs}`, () =>
    readAllPages(read, fromTs, toTs),
  );
}

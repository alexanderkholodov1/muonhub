"use client";

/**
 * Reads every page of a ranged query (sampled minutes, seismic events, particle minutes) for a
 * fixed range, with visible loading and error states (spec 0097 FR12).
 */
import type { v2 as dp } from "@muonhub/data-provider";
import { useResource, type Resource } from "@/lib/data/useResource";

export type RangeReader<T> = (query: {
  fromTs: number;
  toTs: number;
  limit: number;
  cursor: string | null;
}) => Promise<dp.Page<T>>;

export async function readAllPages<T>(
  read: RangeReader<T>,
  fromTs: number,
  toTs: number,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const page: dp.Page<T> = await read({ fromTs, toTs, limit: 2000, cursor });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return out;
}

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

/** Reads every page of a ranged query for a fixed range (spec 0097 FR12). */
import type { v2 as dp } from "@muonhub/data-provider";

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

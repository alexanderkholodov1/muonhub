// @vitest-environment node
import { expect, it } from "vitest";
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { exportAccount } from "./export.js";

it("exports the account as valid JSON, page by page, and counts what it had to skip (spec 0094 FR4)", async () => {
  const empty = { count: 0, samples: [] };
  const pages = [[{ ts: 1 }, { ts: 2 }], [{ ts: 3 }]];
  const fake = {
    getUser: async () => ({ uid: "u", displayName: 'A "quoted" name' }),
    listMyStations: async () => ({
      items: [{ id: "a" }, { id: "b" }],
      quarantine: { count: 1, samples: [] },
    }),
    listDevices: async () => ({ items: [{ id: "d" }], quarantine: empty }),
    listStreams: async (id: string) => ({
      items: id === "a" ? [{ id: "s1" }, { id: "s2" }] : [],
      quarantine: empty,
    }),
    listSessions: async () => ({ items: [], quarantine: empty }),
    readMinutes: async (_id: string, q: { cursor?: string | null }) => ({
      items: pages[q.cursor === "next" ? 1 : 0] as unknown as v2.MinuteRecord[],
      quarantine: empty,
      nextCursor: q.cursor === "next" ? null : "next",
    }),
    readSampledMinutes: async (id: string) => ({
      items: id === "s2" ? [{ ts: 7, sessionId: "x" }] : [],
      quarantine: empty,
      nextCursor: null,
    }),
    readSeismicEvents: async () => ({ items: [], quarantine: empty, nextCursor: null }),
    listMuographyHours: async () => ({ items: [], quarantine: empty, nextCursor: null }),
  } as unknown as dp.DataProviderV2;
  const seen: number[] = [];
  const blob = await exportAccount(fake, "u", (n) => void seen.push(n), 10);
  const out = JSON.parse(await new Response(blob).text()) as Record<string, unknown>;
  expect(out).toMatchObject({
    user: { displayName: 'A "quoted" name' },
    stations: [
      {
        station: { id: "a" },
        streams: [{ minutes: [{ ts: 1 }, { ts: 2 }, { ts: 3 }] }, { sampledMinutes: [{ ts: 7 }] }],
      },
      { station: { id: "b" }, streams: [] },
    ],
    minuteCount: 7,
    invalidRecordsSkipped: 1,
  });
  expect(seen.at(-1)).toBe(7);
});

import { describe, expect, it } from "vitest";
import { createMemoryProviderV2, MemoryStore } from "./memory-provider.js";
import { muographyHour } from "./muography-fixture.js";

const H0 = Date.UTC(2026, 0, 1, 5);
const STREAM = "abcdefghijklmnopqrst";

describe("muography hours (memory provider, spec 0096 FR16)", () => {
  it("creates once, lists a range oldest first with paging, refuses a rewrite", async () => {
    const p = createMemoryProviderV2({ store: new MemoryStore() });
    for (let k = 0; k < 5; k++) await p.putMuographyHour(muographyHour(H0 + k * 3_600_000));
    await expect(p.putMuographyHour(muographyHour(H0))).rejects.toMatchObject({
      code: "already-exists",
    });
    const page = await p.listMuographyHours(STREAM, H0 + 3_600_000, H0 + 4 * 3_600_000, {
      limit: 2,
    });
    expect(page.items.map((h) => h.hourStart)).toEqual([H0 + 3_600_000, H0 + 7_200_000]);
    const next = await p.listMuographyHours(STREAM, H0 + 3_600_000, H0 + 4 * 3_600_000, {
      limit: 2,
      cursor: page.nextCursor,
    });
    expect(next.items.map((h) => h.hourStart)).toEqual([H0 + 10_800_000]);
  });

  it("rejects invalid documents and ranges", async () => {
    const p = createMemoryProviderV2({ store: new MemoryStore() });
    await expect(p.putMuographyHour({ ...muographyHour(H0), counts: [1] })).rejects.toBeTruthy();
    await expect(p.listMuographyHours(STREAM, 10, 5)).rejects.toBeTruthy();
    await expect(p.listMuographyHours(STREAM, 0, 5, { limit: 500 })).rejects.toBeTruthy();
  });
});

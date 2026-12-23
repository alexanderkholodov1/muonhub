import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { createMemoryProviderV2, MemoryStore } from "./memory-provider.js";
import { OWNER, STATION_ID, STREAM_ID, T0 } from "./fixtures.js";

const recipe = (id: string, version: number): v2.Recipe => ({
  schemaVersion: 2,
  id,
  version,
  stationId: STATION_ID,
  name: `Recipe ${id}`,
  steps: [{ kind: "deadTime", enabled: true }],
  authorUid: OWNER,
  createdAt: T0,
});

const view = (id: string, version: number): v2.View => ({
  schemaVersion: 2,
  id,
  version,
  streamId: STREAM_ID,
  name: `View ${id}`,
  recipe: { id: "r", version: 1 },
  steps: [{ kind: "deadTime", enabled: true }],
  authorUid: OWNER,
  createdAt: T0,
});

const derived = (id: string, createdAt: number): v2.DerivedSeries => ({
  schemaVersion: 2,
  id,
  streamId: STREAM_ID,
  derived: true,
  label: "Corrected hourly rate",
  requestedBy: OWNER,
  producedBy: "web",
  source: {
    viewId: "v",
    viewVersion: 1,
    steps: [],
    fromTs: T0,
    toTs: T0 + 3_600_000,
    physicsVersion: "2.0.0",
  },
  quantity: "rate",
  unit: "s⁻¹",
  binMs: 3_600_000,
  ts: [T0],
  value: [2.4],
  sigma: [0.03],
  uncorrected: [false],
  applied: ["deadTime"],
  notApplied: [],
  excludedCells: 0,
  createdAt,
});

function setup() {
  const store = new MemoryStore();
  return createMemoryProviderV2({ store, now: () => T0 + 5_000 });
}

describe("memory provider — recipes, views, derived series (spec 0095)", () => {
  it("recipes are versioned, append-only and listed by id then version", async () => {
    const p = setup();
    await p.addRecipe(recipe("b", 1));
    await p.addRecipe(recipe("a", 2));
    await p.addRecipe(recipe("a", 1));
    await expect(p.addRecipe(recipe("a", 1))).rejects.toMatchObject({ code: "already-exists" });
    await expect(
      p.addRecipe({ ...recipe("c", 1), steps: [{ kind: "nope" }] } as unknown as v2.Recipe),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    const list = await p.listRecipes(STATION_ID);
    expect(list.items.map((r) => `${r.id}${r.version}`)).toEqual(["a1", "a2", "b1"]);
  });

  it("views are append-only per stream", async () => {
    const p = setup();
    await p.addView(view("v", 2));
    await p.addView(view("v", 1));
    await expect(p.addView(view("v", 2))).rejects.toMatchObject({ code: "already-exists" });
    expect((await p.listViews(STREAM_ID)).items.map((v) => v.version)).toEqual([1, 2]);
  });

  it("derived series are create-only, listed newest first, and deletable without touching raw data", async () => {
    const p = setup();
    await p.materializeView(derived("d1", T0));
    await p.materializeView(derived("d2", T0 + 10));
    await expect(p.materializeView(derived("d1", T0))).rejects.toMatchObject({
      code: "already-exists",
    });
    await expect(p.materializeView({ ...derived("d3", T0), value: [] })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    expect((await p.listDerived(STREAM_ID)).items.map((d) => d.id)).toEqual(["d2", "d1"]);
    await p.deleteDerived(STREAM_ID, "d1");
    expect((await p.listDerived(STREAM_ID)).items.map((d) => d.id)).toEqual(["d2"]);
    await expect(p.deleteDerived(STREAM_ID, "d1")).rejects.toMatchObject({ code: "not-found" });
  });
});

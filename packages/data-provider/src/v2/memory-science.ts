/**
 * In-memory implementation of {@link ScienceApi} (spec 0095), sharing the memory provider's store
 * helpers so that it behaves like the Firebase provider: create-only documents, validation at the
 * boundary, quarantine of invalid stored records.
 */
import { v2 } from "@muonhub/shared";
import { DataProviderError } from "./errors.js";
import { emptyQuarantine, type ListResult } from "./quarantine.js";
import { PLAN_LIMIT, byIdThenVersion, type ScienceApi } from "./science-api.js";

export interface MemoryScienceHelpers {
  validate<T>(schema: { parse(v: unknown): T }, value: unknown, what: string): T;
  createDoc(path: string, value: unknown): void;
  listDocs<T>(prefix: string, schema: { parse(v: unknown): T }): ListResult<T>;
  now(): number;
  hasDoc(path: string): boolean;
  deleteDoc(path: string): void;
}

export function memoryScience(h: MemoryScienceHelpers): ScienceApi {
  return {
    async addRecipe(input) {
      const r = h.validate(v2.RecipeSchema, input, "recipe");
      h.createDoc(`stations/${r.stationId}/recipes/${v2.versionedDocId(r.id, r.version)}`, r);
    },
    async listRecipes(stationId) {
      const r = h.listDocs(`stations/${stationId}/recipes`, v2.RecipeSchema);
      return { ...r, items: r.items.sort(byIdThenVersion) };
    },
    async addView(input) {
      const v = h.validate(v2.ViewSchema, input, "view");
      h.createDoc(`streams/${v.streamId}/views/${v2.versionedDocId(v.id, v.version)}`, v);
    },
    async listViews(streamId) {
      const r = h.listDocs(`streams/${streamId}/views`, v2.ViewSchema);
      return { ...r, items: r.items.sort(byIdThenVersion) };
    },
    async materializeView(input) {
      const d = h.validate(v2.DerivedSeriesSchema, input, "derived series");
      h.createDoc(`streams/${d.streamId}/derived/${d.id}`, d);
    },
    async listDerived(streamId) {
      const r = h.listDocs(`streams/${streamId}/derived`, v2.DerivedSeriesSchema);
      return { ...r, items: r.items.sort((a, b) => b.createdAt - a.createdAt) };
    },
    async registerSeismicPlan(input) {
      const plan = h.validate(v2.NewSeismicPlanSchema, input, "seismic plan");
      const stored: v2.SeismicPlan = { ...plan, registeredAt: h.now() };
      h.createDoc(`streams/${plan.streamId}/plans/${plan.id}`, stored);
      return stored;
    },
    async listSeismicPlans(streamId, options) {
      const r = h.listDocs(`streams/${streamId}/plans`, v2.SeismicPlanSchema);
      const all = r.items.sort((a, b) => b.registeredAt - a.registeredAt || (a.id < b.id ? 1 : -1));
      const cursor = options?.cursor ?? null;
      const start = cursor === null ? 0 : all.findIndex((p) => p.id === cursor) + 1;
      if (cursor !== null && start === 0) throw new DataProviderError("invalid-argument");
      const items = all.slice(start, start + PLAN_LIMIT);
      return {
        items,
        // Damaged plans have no readable time to place them by: they are counted once.
        quarantine: cursor === null ? r.quarantine : emptyQuarantine(),
        nextCursor: items.length < PLAN_LIMIT ? null : (items.at(-1)?.id ?? null),
      };
    },
    serverNow: async () => h.now(),
    async deleteDerived(streamId, derivedId) {
      const path = `streams/${streamId}/derived/${derivedId}`;
      if (!h.hasDoc(path)) throw new DataProviderError("not-found");
      h.deleteDoc(path);
    },
  };
}

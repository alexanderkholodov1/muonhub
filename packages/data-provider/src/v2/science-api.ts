/**
 * Science records of the data layer (spec 0095 FR14): station-scoped recipes, stream views and
 * labelled derived series. Recipes and views are versioned and append-only; a derived series is
 * created only by an explicit request and may be deleted by the station owner; raw data is never
 * touched. The plan of a seismic analysis is stored once and never changed (spec 0115).
 */
import type { v2 } from "@muonhub/shared";
import type { ListResult, Page } from "./quarantine.js";

export interface ScienceApi {
  /** Create-only at `stations/{stationId}/recipes/{id}_v{version}`; `already-exists` otherwise. */
  addRecipe(recipe: v2.Recipe): Promise<void>;
  /** Every version of every recipe of the station, by id then version. */
  listRecipes(stationId: string): Promise<ListResult<v2.Recipe>>;
  /** Create-only at `streams/{streamId}/views/{id}_v{version}`. */
  addView(view: v2.View): Promise<void>;
  /** Stored views of the stream, by id then version (the raw view is built in, never listed). */
  listViews(streamId: string): Promise<ListResult<v2.View>>;
  /** Stores a labelled derived series (explicit request only). Create-only. */
  materializeView(series: v2.DerivedSeries): Promise<void>;
  /** Derived series of the stream, newest first. */
  listDerived(streamId: string): Promise<ListResult<v2.DerivedSeries>>;
  /**
   * Stores the plan of a seismic analysis and returns it with the time the server gave it. Create-only
   * at `streams/{streamId}/plans/{id}`: a plan is never changed nor deleted.
   */
  registerSeismicPlan(plan: v2.NewSeismicPlan): Promise<v2.SeismicPlan>;
  /** The plans of the particle stream, newest first, 100 at a time; `cursor` gives the older ones. */
  listSeismicPlans(
    streamId: string,
    options?: { cursor?: string | null },
  ): Promise<Page<v2.SeismicPlan>>;
  /** The server's clock now (epoch ms), for what a wrong clock here must not decide. */
  serverNow(): Promise<number>;
  /** Removes a derived series (station owner only); raw data is not affected. */
  deleteDerived(streamId: string, derivedId: string): Promise<void>;
}

export const PLAN_LIMIT = 100;

export const byIdThenVersion = <T extends { id: string; version: number }>(a: T, b: T): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version;

/**
 * Firebase implementation of {@link ScienceApi} (spec 0095): Firestore documents under the
 * station (recipes) and the stream (views, derived series). Reads come from the server; creates
 * are strict (never overwrite); the rules decide who may write.
 */
import {
  collection,
  deleteDoc,
  doc,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QuerySnapshot,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import { DataProviderError } from "./errors.js";
import { parseEntries, type ListResult } from "./quarantine.js";
import { PLAN_LIMIT, byIdThenVersion, type ScienceApi } from "./science-api.js";

export interface FirebaseScienceHelpers {
  readonly fs: Firestore;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  parse<T>(schema: { parse(value: unknown): T }, value: unknown, what: string): T;
  createStrict(writes: readonly [ref: DocumentReference, data: object][]): Promise<void>;
  listParsed<T>(q: Query, schema: { parse(value: unknown): T }): Promise<ListResult<T>>;
  serverNow(): Promise<number>;
  serverDoc(ref: DocumentReference): Promise<DocumentSnapshot>;
  serverDocs(q: Query): Promise<QuerySnapshot>;
}

/** A stored plan, with the server's time as every other time of the contracts. */
const StoredPlan = {
  parse(value: unknown): v2.SeismicPlan {
    const at = (value as { registeredAt?: unknown }).registeredAt;
    if (!(at instanceof Timestamp)) throw new TypeError("the time is not the server's");
    return v2.SeismicPlanSchema.parse({ ...(value as object), registeredAt: at.toMillis() });
  },
};

export function firebaseScience(h: FirebaseScienceHelpers): ScienceApi {
  const { fs, guard } = h;
  return {
    addRecipe: (input) =>
      guard(async () => {
        const r = h.parse(v2.RecipeSchema, input, "recipe");
        const id = v2.versionedDocId(r.id, r.version);
        await h.createStrict([[doc(fs, "stations", r.stationId, "recipes", id), r]]);
      }),
    listRecipes: (stationId) =>
      guard(async () => {
        const r = await h.listParsed(
          collection(fs, "stations", stationId, "recipes"),
          v2.RecipeSchema,
        );
        return { ...r, items: r.items.sort(byIdThenVersion) };
      }),
    addView: (input) =>
      guard(async () => {
        const v = h.parse(v2.ViewSchema, input, "view");
        const id = v2.versionedDocId(v.id, v.version);
        await h.createStrict([[doc(fs, "streams", v.streamId, "views", id), v]]);
      }),
    listViews: (streamId) =>
      guard(async () => {
        const r = await h.listParsed(collection(fs, "streams", streamId, "views"), v2.ViewSchema);
        return { ...r, items: r.items.sort(byIdThenVersion) };
      }),
    materializeView: (input) =>
      guard(async () => {
        const d = h.parse(v2.DerivedSeriesSchema, input, "derived series");
        await h.createStrict([[doc(fs, "streams", d.streamId, "derived", d.id), d]]);
      }),
    listDerived: (streamId) =>
      guard(async () => {
        const r = await h.listParsed(
          collection(fs, "streams", streamId, "derived"),
          v2.DerivedSeriesSchema,
        );
        return { ...r, items: r.items.sort((a, b) => b.createdAt - a.createdAt) };
      }),
    registerSeismicPlan: (input) =>
      guard(async () => {
        const plan = h.parse(v2.NewSeismicPlanSchema, input, "seismic plan");
        const ref = doc(fs, "streams", plan.streamId, "plans", plan.id);
        await h.createStrict([[ref, { ...plan, registeredAt: serverTimestamp() }]]);
        return StoredPlan.parse((await h.serverDoc(ref)).data());
      }),
    listSeismicPlans: (streamId, options) =>
      guard(async () => {
        const plans = collection(fs, "streams", streamId, "plans");
        const from = [];
        if (options?.cursor != null) {
          const last = await h.serverDoc(doc(plans, options.cursor));
          if (!last.exists()) throw new DataProviderError("invalid-argument");
          from.push(startAfter(last));
        }
        const { docs } = await h.serverDocs(
          query(plans, orderBy("registeredAt", "desc"), ...from, limit(PLAN_LIMIT)),
        );
        const r = parseEntries(
          docs.map((d) => [d.id, d.data()] as const),
          (_, value) => StoredPlan.parse(value),
        );
        return { ...r, nextCursor: docs.length < PLAN_LIMIT ? null : (docs.at(-1)?.id ?? null) };
      }),
    serverNow: () => guard(() => h.serverNow()),
    deleteDerived: (streamId, derivedId) =>
      guard(async () => {
        const ref = doc(fs, "streams", streamId, "derived", derivedId);
        if (!(await h.serverDoc(ref)).exists()) throw new DataProviderError("not-found");
        await deleteDoc(ref);
      }),
  };
}

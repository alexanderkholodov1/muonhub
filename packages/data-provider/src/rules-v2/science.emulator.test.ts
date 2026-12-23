/**
 * Rules v2 — recipes, views and derived series (spec 0095 FR11–FR14), with real client identities
 * and negative cases (ADR-009).
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import type { v2 } from "@muonhub/shared";
import {
  ST_OTHER,
  ST_PRIV,
  S_OTHER,
  S_PRIV,
  S_PUB,
  UID,
  emulatorOn,
  fsAs,
  initEnv,
  now,
  seed,
  type Who,
} from "./fixtures.js";

const describeEmu = emulatorOn ? describe : describe.skip;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initEnv();
});
beforeEach(async () => {
  await seed(env);
});
afterAll(async () => {
  await env?.cleanup();
});

const recipe = (stationId: string, author: string, version = 1): v2.Recipe => ({
  schemaVersion: 2,
  id: "filtered",
  version,
  stationId,
  name: "Filtered",
  steps: [{ kind: "deadTime", enabled: true }],
  authorUid: author,
  createdAt: now() - 1000,
});

const view = (streamId: string, author: string, version = 1): v2.View => ({
  schemaVersion: 2,
  id: "pure",
  version,
  streamId,
  name: "Pure",
  recipe: { id: "filtered", version: 1 },
  steps: [],
  authorUid: author,
  createdAt: now() - 1000,
});

const derived = (streamId: string, by: string, id = "d1"): v2.DerivedSeries => ({
  schemaVersion: 2,
  id,
  streamId,
  derived: true,
  label: "Corrected hourly rate",
  requestedBy: by,
  producedBy: "web",
  source: {
    viewId: "pure",
    viewVersion: 1,
    steps: [],
    fromTs: 0,
    toTs: 3_600_000,
    physicsVersion: "2.0.0",
  },
  quantity: "rate",
  unit: "s⁻¹",
  binMs: 3_600_000,
  ts: [0],
  value: [2.4],
  sigma: [0.03],
  uncorrected: [false],
  applied: ["deadTime"],
  notApplied: [],
  excludedCells: 0,
  createdAt: now() - 1000,
});

const recipeRef = (who: Who, stationId: string, docId = "filtered_v1") =>
  doc(fsAs(env, who), `stations/${stationId}/recipes/${docId}`);
const viewRef = (who: Who, streamId: string, docId = "pure_v1") =>
  doc(fsAs(env, who), `streams/${streamId}/views/${docId}`);
const derivedRef = (who: Who, streamId: string, id = "d1") =>
  doc(fsAs(env, who), `streams/${streamId}/derived/${id}`);

describeEmu("stations/{id}/recipes", () => {
  it("owner and editor create versions; viewer, stranger and anonymous cannot", async () => {
    await assertSucceeds(setDoc(recipeRef("owner", ST_PRIV), recipe(ST_PRIV, UID.owner)));
    await assertSucceeds(
      setDoc(recipeRef("editor", ST_PRIV, "filtered_v2"), recipe(ST_PRIV, UID.editor, 2)),
    );
    await assertFails(
      setDoc(recipeRef("viewer", ST_PRIV, "filtered_v3"), recipe(ST_PRIV, UID.viewer, 3)),
    );
    await assertFails(
      setDoc(recipeRef("stranger", ST_PRIV, "filtered_v3"), recipe(ST_PRIV, UID.stranger, 3)),
    );
    await assertFails(
      setDoc(recipeRef("anon", ST_PRIV, "filtered_v3"), recipe(ST_PRIV, UID.owner, 3)),
    );
  });

  it("is append-only, bound to its id, station and author", async () => {
    await assertSucceeds(setDoc(recipeRef("owner", ST_PRIV), recipe(ST_PRIV, UID.owner)));
    await assertFails(updateDoc(recipeRef("owner", ST_PRIV), { name: "Changed" }));
    await assertFails(deleteDoc(recipeRef("owner", ST_PRIV)));
    await assertFails(
      setDoc(recipeRef("owner", ST_PRIV, "filtered_v9"), recipe(ST_PRIV, UID.owner, 2)),
    );
    await assertFails(
      setDoc(recipeRef("owner", ST_PRIV, "filtered_v2"), recipe(ST_OTHER, UID.owner, 2)),
    );
    await assertFails(
      setDoc(recipeRef("editor", ST_PRIV, "filtered_v2"), recipe(ST_PRIV, UID.owner, 2)),
    );
    await assertFails(
      setDoc(recipeRef("owner", ST_PRIV, "filtered_v2"), {
        ...recipe(ST_PRIV, UID.owner, 2),
        extra: 1,
      }),
    );
    await assertFails(setDoc(recipeRef("stranger", ST_OTHER), recipe(ST_OTHER, UID.owner)));
  });

  it("station readers read; strangers do not", async () => {
    await assertSucceeds(setDoc(recipeRef("owner", ST_PRIV), recipe(ST_PRIV, UID.owner)));
    await assertSucceeds(getDoc(recipeRef("viewer", ST_PRIV)));
    await assertSucceeds(getDocs(collection(fsAs(env, "viewer"), `stations/${ST_PRIV}/recipes`)));
    await assertFails(getDoc(recipeRef("stranger", ST_PRIV)));
    await assertFails(getDocs(collection(fsAs(env, "anon"), `stations/${ST_PRIV}/recipes`)));
  });
});

describeEmu("streams/{id}/views", () => {
  it("writers create, readers read, nobody edits; strangers neither", async () => {
    await assertSucceeds(setDoc(viewRef("editor", S_PRIV), view(S_PRIV, UID.editor)));
    await assertSucceeds(getDoc(viewRef("viewer", S_PRIV)));
    await assertFails(getDoc(viewRef("stranger", S_PRIV)));
    await assertFails(setDoc(viewRef("viewer", S_PRIV, "pure_v2"), view(S_PRIV, UID.viewer, 2)));
    await assertFails(updateDoc(viewRef("owner", S_PRIV), { name: "x" }));
    await assertFails(deleteDoc(viewRef("owner", S_PRIV)));
    await assertFails(setDoc(viewRef("owner", S_PRIV, "pure_v2"), view(S_OTHER, UID.owner, 2)));
    await assertFails(setDoc(viewRef("owner", S_OTHER), view(S_OTHER, UID.owner)));
  });
});

describeEmu("streams/{id}/derived", () => {
  it("only an explicit, labelled, aligned series by a writer is stored", async () => {
    await assertSucceeds(setDoc(derivedRef("editor", S_PRIV), derived(S_PRIV, UID.editor)));
    await assertFails(
      setDoc(derivedRef("viewer", S_PRIV, "d2"), derived(S_PRIV, UID.viewer, "d2")),
    );
    await assertFails(
      setDoc(derivedRef("owner", S_PRIV, "d2"), {
        ...derived(S_PRIV, UID.owner, "d2"),
        derived: false,
      }),
    );
    await assertFails(
      setDoc(derivedRef("owner", S_PRIV, "d2"), { ...derived(S_PRIV, UID.owner, "d2"), label: "" }),
    );
    await assertFails(
      setDoc(derivedRef("owner", S_PRIV, "d2"), { ...derived(S_PRIV, UID.owner, "d2"), value: [] }),
    );
    await assertFails(setDoc(derivedRef("owner", S_PRIV, "d2"), derived(S_PRIV, UID.editor, "d2")));
    await assertFails(setDoc(derivedRef("stranger", S_OTHER), derived(S_PRIV, UID.stranger)));
  });

  it("is never updated; only the station owner deletes", async () => {
    await assertSucceeds(setDoc(derivedRef("owner", S_PRIV), derived(S_PRIV, UID.owner)));
    await assertFails(updateDoc(derivedRef("owner", S_PRIV), { label: "Other" }));
    await assertFails(deleteDoc(derivedRef("editor", S_PRIV)));
    await assertSucceeds(getDoc(derivedRef("viewer", S_PRIV)));
    await assertFails(getDoc(derivedRef("stranger", S_PRIV)));
    await assertSucceeds(deleteDoc(derivedRef("owner", S_PRIV)));
  });
});

describeEmu("streams/{id}/plans (spec 0115)", () => {
  const text = `{"particleStreamId":"${S_PRIV}","title":"Prueba — ρ ≠ 0"}`;
  const hashOf = (t: string): string => createHash("sha256").update(t).digest("hex");
  const plan = (author: string, over: object = {}) => ({
    schemaVersion: 2,
    id: hashOf(text),
    streamId: S_PRIV,
    seismicStreamId: S_PUB,
    protocol: text,
    authorUid: author,
    registeredAt: serverTimestamp(),
    ...over,
  });
  const ref = (who: Who, id = hashOf(text), stream = S_PRIV) =>
    doc(fsAs(env, who), `streams/${stream}/plans/${id}`);

  for (const who of ["owner", "editor"] as const)
    it(`${who} stores a plan once; nobody changes or deletes it`, async () => {
      await assertSucceeds(setDoc(ref(who), plan(UID[who])));
      await assertFails(setDoc(ref(who), plan(UID[who])));
      for (const other of ["owner", who, "admin"] as const) {
        await assertFails(updateDoc(ref(other), { registeredAt: serverTimestamp() }));
        await assertFails(deleteDoc(ref(other)));
      }
    });

  it("refuses viewers, strangers, and a plan in somebody else's name", async () => {
    for (const who of ["viewer", "stranger", "admin"] as const)
      await assertFails(setDoc(ref(who), plan(UID[who])));
    await assertFails(setDoc(ref("anon"), plan(UID.owner)));
    await assertFails(setDoc(ref("editor"), plan(UID.owner)));
  });

  it("refuses a time the client chose, even the present", async () => {
    const day = 86_400_000;
    for (const ms of [now() - day, now(), now() + day])
      await assertFails(
        setDoc(ref("owner"), plan(UID.owner, { registeredAt: Timestamp.fromMillis(ms) })),
      );
    await assertFails(setDoc(ref("owner"), plan(UID.owner, { registeredAt: now() })));
  });

  it("refuses an id that is not the hash of the text", async () => {
    const other = hashOf("other");
    await assertFails(setDoc(ref("owner", other), plan(UID.owner)));
    await assertFails(setDoc(ref("owner", other), plan(UID.owner, { id: other })));
    await assertFails(setDoc(ref("owner"), plan(UID.owner, { protocol: `${text} ` })));
    const long = "x".repeat(4001);
    await assertFails(
      setDoc(ref("owner", hashOf(long)), plan(UID.owner, { id: hashOf(long), protocol: long })),
    );
  });

  it("refuses another shape, another stream, and a seismic stream its author cannot read", async () => {
    await assertFails(setDoc(ref("owner"), plan(UID.owner, { result: "significant" })));
    await assertFails(setDoc(ref("owner"), plan(UID.owner, { streamId: S_PUB })));
    await assertFails(setDoc(ref("owner"), plan(UID.owner, { seismicStreamId: S_OTHER })));
    await assertFails(setDoc(ref("owner"), plan(UID.owner, { seismicStreamId: "none" })));
    await assertFails(
      setDoc(ref("owner", hashOf(text), S_OTHER), plan(UID.owner, { streamId: S_OTHER })),
    );
  });

  it("is read by the station's readers, at most 100 at a time", async () => {
    await assertSucceeds(setDoc(ref("owner"), plan(UID.owner)));
    await assertSucceeds(getDoc(ref("viewer")));
    await assertFails(getDoc(ref("stranger")));
    const all = (who: Who) => collection(fsAs(env, who), `streams/${S_PRIV}/plans`);
    await assertSucceeds(getDocs(query(all("viewer"), limit(100))));
    await assertFails(getDocs(all("viewer")));
    await assertFails(getDocs(query(all("stranger"), limit(1))));
  });
});

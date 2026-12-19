/**
 * Rules v2 — muography hours (spec 0096 FR16): create-only by station writers, readable like day
 * summaries, keys and sizes bounded.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { emulatorOn, fsAs, initEnv, S_PRIV, S_PUB, seed, type Who } from "./fixtures.js";
import { muographyHour } from "../v2/muography-fixture.js";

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

const H = Math.floor((Date.now() - 2 * 3_600_000) / 3_600_000) * 3_600_000;
const id = (hourStart: number, session = "s1"): string => `${hourStart}_${session}`;
const ref = (who: Who, streamId: string, docId: string) =>
  doc(fsAs(env, who), `streams/${streamId}/muographyHours/${docId}`);

describeEmu("streams/{id}/muographyHours/{hour_session}", () => {
  it("the agent (station writer) creates an hour", async () => {
    await assertSucceeds(setDoc(ref("agent", S_PRIV, id(H)), muographyHour(H, "s1", S_PRIV)));
  });
  it("denies an update or delete (write-once)", async () => {
    await assertSucceeds(setDoc(ref("agent", S_PRIV, id(H)), muographyHour(H, "s1", S_PRIV)));
    await assertFails(updateDoc(ref("agent", S_PRIV, id(H)), { completeMinutes: 59 }));
    await assertFails(setDoc(ref("agent", S_PRIV, id(H)), muographyHour(H, "s1", S_PRIV)));
    await assertFails(deleteDoc(ref("owner", S_PRIV, id(H))));
  });
  it("denies a mismatched id, stream, unaligned or future hour, wrong bin count, extra keys", async () => {
    const h = muographyHour(H, "s1", S_PRIV);
    await assertFails(setDoc(ref("agent", S_PRIV, id(H, "s2")), h));
    await assertFails(setDoc(ref("agent", S_PRIV, id(H)), { ...h, streamId: S_PUB }));
    await assertFails(setDoc(ref("agent", S_PRIV, id(H + 1)), { ...h, hourStart: H + 1 }));
    const future = H + 48 * 3_600_000;
    await assertFails(setDoc(ref("agent", S_PRIV, id(future)), { ...h, hourStart: future }));
    await assertFails(setDoc(ref("agent", S_PRIV, id(H)), { ...h, counts: [1, 2, 3] }));
    await assertFails(setDoc(ref("agent", S_PRIV, id(H)), { ...h, rawHits: [] }));
    await assertFails(setDoc(ref("agent", S_PRIV, id(H)), { ...h, liveMs: 3_600_001 }));
    await assertFails(
      setDoc(ref("agent", S_PRIV, id(H)), { ...h, provenance: { ...h.provenance, email: "x" } }),
    );
  });
  for (const who of ["viewer", "stranger", "anon"] as const) {
    it(`denies ${who} creating an hour`, async () => {
      await assertFails(setDoc(ref(who, S_PRIV, id(H)), muographyHour(H, "s1", S_PRIV)));
    });
  }
  it("members read a private stream's hours; strangers and anonymous do not", async () => {
    await assertSucceeds(setDoc(ref("agent", S_PRIV, id(H)), muographyHour(H, "s1", S_PRIV)));
    await assertSucceeds(getDoc(ref("viewer", S_PRIV, id(H))));
    await assertFails(getDoc(ref("stranger", S_PRIV, id(H))));
    await assertFails(getDoc(ref("anon", S_PRIV, id(H))));
  });
  it("anyone reads a public station's hours with a bounded list", async () => {
    await assertSucceeds(setDoc(ref("agent", S_PUB, id(H)), muographyHour(H, "s1", S_PUB)));
    await assertSucceeds(getDoc(ref("anon", S_PUB, id(H))));
    const col = collection(fsAs(env, "anon"), `streams/${S_PUB}/muographyHours`);
    await assertSucceeds(getDocs(query(col, limit(200))));
    await assertFails(getDocs(query(col, limit(201))));
    await assertFails(getDocs(col));
  });
});

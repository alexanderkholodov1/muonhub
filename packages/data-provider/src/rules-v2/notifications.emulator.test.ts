/**
 * Rules v2 — notifications (spec 0105 CA1): only their person reads them (bounded list), marks one
 * read once and deletes them; no client creates one; nothing else changes. Real identities.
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
import { S_PRIV, ST_PRIV, UID, emulatorOn, fsAs, initEnv, seed, type Who } from "./fixtures.js";

const describeEmu = emulatorOn ? describe : describe.skip;
let env: RulesTestEnvironment;
const T = Date.now() - 3_600_000;
const note = (id: string) => ({
  schemaVersion: 2,
  id,
  kind: "silence",
  streamId: S_PRIV,
  stationId: ST_PRIV,
  since: T,
  createdAt: T,
});

beforeAll(async () => {
  env = await initEnv();
});
beforeEach(async () => {
  await seed(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `users/${UID.owner}/notifications/n1`), note("n1"));
  });
});
afterAll(async () => {
  await env?.cleanup();
});

const ref = (who: Who, id = "n1", uid: string = UID.owner) =>
  doc(fsAs(env, who), `users/${uid}/notifications/${id}`);
const mine = (who: Who, uid: string = UID.owner) =>
  collection(fsAs(env, who), `users/${uid}/notifications`);

describeEmu("users/{uid}/notifications", () => {
  it("its person reads one and lists them with a limit up to 50", async () => {
    await assertSucceeds(getDoc(ref("owner")));
    await assertSucceeds(getDocs(query(mine("owner"), limit(50))));
    await assertFails(getDocs(query(mine("owner"), limit(51))));
    await assertFails(getDocs(mine("owner")));
  });
  it("nobody else reads them, not even an admin or a member of the station", async () => {
    for (const who of ["anon", "stranger", "admin", "editor"] as const) {
      await assertFails(getDoc(ref(who)));
      await assertFails(getDocs(query(mine(who), limit(10))));
    }
  });
  it("no client creates one, not even for itself", async () => {
    await assertFails(setDoc(ref("owner", "n2"), note("n2")));
    await assertFails(setDoc(ref("stranger", "n2"), note("n2")));
  });
  it("its person marks it read once, with a current time, and changes nothing else", async () => {
    await assertFails(updateDoc(ref("owner"), { readAt: Date.now() - 86_400_000 }));
    await assertFails(updateDoc(ref("owner"), { readAt: Date.now(), since: 1 }));
    await assertFails(updateDoc(ref("stranger"), { readAt: Date.now() }));
    await assertSucceeds(updateDoc(ref("owner"), { readAt: Date.now() }));
    await assertFails(updateDoc(ref("owner"), { readAt: Date.now() }));
  });
  it("its person deletes it; nobody else does", async () => {
    await assertFails(deleteDoc(ref("stranger")));
    await assertFails(deleteDoc(ref("admin")));
    await assertSucceeds(deleteDoc(ref("owner")));
  });
});

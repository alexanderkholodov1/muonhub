/**
 * Rules v2 — operations (spec 0099 FR5, FR6, FR9): usage readings, announcements, admin changes
 * with their audit entry. Real client identities, including anonymous, with negative cases
 * (ADR-009). Account removal is covered in `identity.emulator.test.ts`.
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
  writeBatch,
} from "firebase/firestore";
import { UID, emulatorOn, fsAs, initEnv, now, seed, type Who } from "./fixtures.js";

const describeEmu = emulatorOn ? describe : describe.skip;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initEnv();
});
beforeEach(async () => {
  await seed(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(doc(fs, "usageReadings/seedReading"), reading("seedReading", UID.admin));
    await setDoc(doc(fs, "announcements/seedNotice"), notice("seedNotice", UID.admin));
  });
});
afterAll(async () => {
  await env?.cleanup();
});

function reading(id: string, recordedBy: string, over: object = {}) {
  return {
    schemaVersion: 2,
    id,
    takenAt: now() - 60_000,
    source: "console",
    recordedBy,
    values: { rtdbStorageBytes: 123_456_789, firestoreReadsDay: 4200 },
    ...over,
  };
}

function notice(id: string, createdBy: string, over: object = {}) {
  return {
    schemaVersion: 2,
    id,
    text: "Scheduled maintenance on Saturday.",
    level: "info",
    startsAt: now() - 60_000,
    endsAt: now() + 86_400_000,
    createdBy,
    createdAt: now(),
    ...over,
  };
}

const at = (who: Who, path: string) => doc(fsAs(env, who), path);

describeEmu("usage readings", () => {
  it("only admins read them", async () => {
    await assertFails(getDoc(at("anon", "usageReadings/seedReading")));
    await assertFails(getDoc(at("owner", "usageReadings/seedReading")));
    await assertFails(getDocs(collection(fsAs(env, "owner"), "usageReadings")));
    await assertSucceeds(getDocs(collection(fsAs(env, "admin"), "usageReadings")));
  });
  it("only admins create them, as themselves, with known figures", async () => {
    await assertFails(setDoc(at("owner", "usageReadings/r1"), reading("r1", UID.owner)));
    await assertFails(setDoc(at("admin", "usageReadings/r1"), reading("r1", UID.owner)));
    await assertFails(
      setDoc(at("admin", "usageReadings/r1"), reading("r1", UID.admin, { values: { bogus: 1 } })),
    );
    await assertFails(
      setDoc(
        at("admin", "usageReadings/r1"),
        reading("r1", UID.admin, { values: { rtdbStorageBytes: -5 } }),
      ),
    );
    await assertFails(
      setDoc(at("admin", "usageReadings/r1"), reading("r1", UID.admin, { values: {} })),
    );
    await assertFails(
      setDoc(
        at("admin", "usageReadings/r1"),
        reading("r1", UID.admin, { takenAt: now() + 3_600_000 }),
      ),
    );
    await assertSucceeds(setDoc(at("admin", "usageReadings/r1"), reading("r1", UID.admin)));
  });
  it("are never edited or deleted, not even by an admin", async () => {
    await assertFails(
      updateDoc(at("admin", "usageReadings/seedReading"), { "values.rtdbStorageBytes": 1 }),
    );
    await assertFails(deleteDoc(at("admin", "usageReadings/seedReading")));
  });
});

describeEmu("announcements", () => {
  it("signed-in users read them, in bounded lists; anonymous visitors do not", async () => {
    await assertFails(getDoc(at("anon", "announcements/seedNotice")));
    await assertFails(getDocs(query(collection(fsAs(env, "anon"), "announcements"), limit(20))));
    await assertSucceeds(getDoc(at("viewer", "announcements/seedNotice")));
    await assertSucceeds(
      getDocs(query(collection(fsAs(env, "viewer"), "announcements"), limit(20))),
    );
    await assertFails(getDocs(collection(fsAs(env, "viewer"), "announcements")));
  });
  it("only an admin creates one, as themselves", async () => {
    await assertFails(setDoc(at("owner", "announcements/n1"), notice("n1", UID.owner)));
    await assertFails(setDoc(at("admin", "announcements/n1"), notice("n1", UID.owner)));
    await assertFails(
      setDoc(at("admin", "announcements/n1"), notice("n1", UID.admin, { text: "x".repeat(501) })),
    );
    await assertSucceeds(setDoc(at("admin", "announcements/n1"), notice("n1", UID.admin)));
  });
  it("an admin only ends one earlier; the text never changes and nobody deletes it", async () => {
    const ref = at("admin", "announcements/seedNotice");
    await assertFails(updateDoc(at("owner", "announcements/seedNotice"), { endsAt: now() }));
    await assertFails(updateDoc(ref, { text: "Changed." }));
    await assertFails(updateDoc(ref, { endsAt: now() + 2 * 86_400_000 }));
    await assertFails(updateDoc(ref, { endsAt: now() - 3_600_000 })); // before it starts
    await assertSucceeds(updateDoc(ref, { endsAt: now() }));
    await assertFails(deleteDoc(ref));
  });
});

describeEmu("admin changes", () => {
  const auditOf = (id: string, target: string, change: string) => ({
    schemaVersion: 2,
    id,
    action: "adminChange",
    actorUid: UID.admin,
    targetId: target,
    details: { change },
    createdAt: now(),
  });
  it("an admin adds and removes an admin with the audit entry in the same batch", async () => {
    const fs = fsAs(env, "admin");
    const add = writeBatch(fs);
    add.set(doc(fs, `admins/${UID.owner}`), { uid: UID.owner, addedBy: UID.admin, addedAt: now() });
    add.set(doc(fs, "audit/auditAdd"), auditOf("auditAdd", UID.owner, "added"));
    await assertSucceeds(add.commit());
    const remove = writeBatch(fs);
    remove.delete(doc(fs, `admins/${UID.owner}`));
    remove.set(doc(fs, "audit/auditRemove"), auditOf("auditRemove", UID.owner, "removed"));
    await assertSucceeds(remove.commit());
  });
  it("a plain user can make no admin, not even themselves", async () => {
    await assertFails(
      setDoc(at("owner", `admins/${UID.owner}`), {
        uid: UID.owner,
        addedBy: UID.owner,
        addedAt: now(),
      }),
    );
    await assertFails(getDocs(collection(fsAs(env, "owner"), "audit")));
  });
});

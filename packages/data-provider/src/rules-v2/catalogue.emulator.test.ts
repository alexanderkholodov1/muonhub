/**
 * Rules v2 — device-type catalogue (spec 0098 FR5–FR9): who reads each status, the author's own
 * status moves, admin-only verification and labels, feedback threads, sampled types and forks.
 * Real client identities, including anonymous, with negative cases (ADR-009).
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
  where,
  writeBatch,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import { UID, deviceType, emulatorOn, fsAs, initEnv, now, seed, type Who } from "./fixtures.js";

const describeEmu = emulatorOn ? describe : describe.skip;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initEnv();
});
beforeEach(async () => {
  await seed(env);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(
      doc(fs, "deviceTypes/commType"),
      deviceType("commType", "community", UID.stranger),
    );
    await setDoc(
      doc(fs, "deviceTypes/inReview/feedback/fbSeed"),
      feedback("fbSeed", "inReview", UID.owner),
    );
  });
});
afterAll(async () => {
  await env?.cleanup();
});

function feedback(
  id: string,
  typeId: string,
  authorUid: string,
  over: object = {},
): v2.DeviceTypeFeedback {
  return {
    schemaVersion: 2,
    id,
    typeId,
    authorUid,
    kind: "report",
    body: "The amplitude column looks like volts, not millivolts.",
    resolved: false,
    createdAt: now(),
    ...over,
  };
}

const ref = (who: Who, id: string) => doc(fsAs(env, who), `deviceTypes/${id}`);

describeEmu("catalogue: reading by status", () => {
  it("anyone reads published types; only signed-in users read community and review", async () => {
    await assertSucceeds(getDoc(ref("anon", "cosmicwatch-v3x")));
    await assertFails(getDoc(ref("anon", "commType")));
    await assertFails(getDoc(ref("anon", "inReview")));
    await assertSucceeds(getDoc(ref("owner", "commType")));
    await assertSucceeds(getDoc(ref("owner", "inReview")));
    await assertFails(getDoc(ref("owner", "myDraft")));
  });

  it("a signed-in user may list the shared statuses; anonymous may not", async () => {
    const q = (who: Who) =>
      query(
        collection(fsAs(env, who), "deviceTypes"),
        where("status", "in", ["community", "review"]),
        limit(100),
      );
    await assertSucceeds(getDocs(q("owner")));
    await assertFails(getDocs(q("anon")));
    // Without a limit, a list could read more than a day's free quota.
    const all = query(
      collection(fsAs(env, "owner"), "deviceTypes"),
      where("status", "==", "community"),
    );
    await assertFails(getDocs(all));
    await assertFails(getDocs(query(all, limit(101))));
  });

  it("a snapshot is read by who may read the type, whatever it was when it was taken", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const fs = ctx.firestore();
      for (const id of ["commType", "myDraft"])
        await setDoc(
          doc(fs, `deviceTypes/${id}/versions/1`),
          deviceType(id, "draft", UID.stranger),
        );
    });
    const version = (who: Who, id: string) => doc(fsAs(env, who), `deviceTypes/${id}/versions/1`);
    await assertSucceeds(getDoc(version("owner", "commType")));
    await assertFails(getDoc(version("anon", "commType")));
    await assertFails(getDoc(version("owner", "myDraft")));
    await assertSucceeds(getDoc(version("stranger", "myDraft")));
  });
});

describeEmu("catalogue: status moves", () => {
  it("the author publishes a draft, asks for review and withdraws it", async () => {
    await assertSucceeds(updateDoc(ref("stranger", "myDraft"), { status: "community" }));
    await assertSucceeds(updateDoc(ref("stranger", "myDraft"), { status: "review" }));
    await assertSucceeds(updateDoc(ref("stranger", "myDraft"), { status: "draft" }));
  });

  it("the author cannot verify, skip a step, change content with a move, or set labels", async () => {
    await assertFails(updateDoc(ref("stranger", "inReview"), { status: "verified" }));
    await assertFails(updateDoc(ref("stranger", "myDraft"), { status: "review" }));
    await assertFails(
      updateDoc(ref("stranger", "commType"), { status: "review", name: "Renamed" }),
    );
    await assertFails(updateDoc(ref("stranger", "commType"), { labels: ["needsReview"] }));
    await assertFails(updateDoc(ref("stranger", "myDraft"), { labels: ["deprecated"] }));
  });

  it("another user cannot move someone else's type", async () => {
    await assertFails(updateDoc(ref("owner", "commType"), { status: "review" }));
    await assertFails(updateDoc(ref("owner", "inReview"), { status: "draft" }));
  });

  it("an admin verifies and sets labels; unknown labels are refused", async () => {
    await assertSucceeds(updateDoc(ref("admin", "inReview"), { status: "verified" }));
    await assertSucceeds(
      updateDoc(ref("admin", "commType"), { labels: ["needsReview", "deprecated"] }),
    );
    await assertFails(updateDoc(ref("admin", "commType"), { labels: ["official"] }));
  });

  it("a status move and its audit entry are written together by the author", async () => {
    const fs = fsAs(env, "stranger");
    const batch = writeBatch(fs);
    batch.update(doc(fs, "deviceTypes/commType"), { status: "review" });
    batch.set(doc(fs, "audit/auditMove1"), {
      schemaVersion: 2,
      id: "auditMove1",
      action: "deviceTypeStatusChange",
      actorUid: UID.stranger,
      targetId: "commType",
      details: { status: "review" },
      createdAt: now(),
    });
    await assertSucceeds(batch.commit());
  });
});

describeEmu("catalogue: versions", () => {
  const publish = (who: Who, type: v2.DeviceType) => {
    const fs = fsAs(env, who);
    const batch = writeBatch(fs);
    batch.set(doc(fs, `deviceTypes/${type.id}/versions/${type.version}`), type);
    batch.set(doc(fs, `deviceTypes/${type.id}`), type);
    return batch.commit();
  };
  const next = async (id: string, version: number): Promise<v2.DeviceType> => ({
    ...((await getDoc(ref("stranger", id))).data() as v2.DeviceType),
    version,
  });

  it("nobody writes a version of somebody else's type, nor one that is not the type", async () => {
    const forged = { ...deviceType("commType", "draft", UID.owner), version: 9 };
    await assertFails(setDoc(doc(fsAs(env, "owner"), "deviceTypes/commType/versions/9"), forged));
    await assertFails(publish("owner", forged));
    const mine = await next("myDraft", 2);
    await assertFails(setDoc(doc(fsAs(env, "stranger"), "deviceTypes/myDraft/versions/2"), mine));
    await assertSucceeds(publish("stranger", mine));
  });

  it("a draft changes only as a newer version: what was reviewed is what is verified", async () => {
    const draft = await next("myDraft", 1);
    await assertFails(setDoc(ref("stranger", "myDraft"), { ...draft, name: "Other content" }));
    await assertFails(updateDoc(ref("stranger", "myDraft"), { "transport.baud": 19200 }));
    await assertSucceeds(publish("stranger", { ...draft, name: "Other content", version: 2 }));
    await assertFails(publish("stranger", { ...draft, version: 1 }));
  });

  it("takes no fields the contract does not have inside sampling and defaults", async () => {
    const type = deviceType("stuffed", "draft", UID.owner);
    await assertFails(
      setDoc(ref("owner", "stuffed"), {
        ...type,
        defaults: { ...type.defaults, geometry: { junk: "x".repeat(1000) } },
      }),
    );
    await assertFails(
      setDoc(ref("owner", "stuffed"), { ...type, sampling: { junk: "x".repeat(1000) } }),
    );
  });
});

describeEmu("catalogue: creating types", () => {
  it("an author cannot create a draft that already carries labels", async () => {
    await assertFails(
      setDoc(ref("owner", "labelled"), {
        ...deviceType("labelled", "draft", UID.owner),
        labels: ["deprecated"],
      }),
    );
  });

  it("a sampled (seismic) type and a fork can be saved as drafts", async () => {
    const sampled = {
      ...v2.SEISMOMETER_GENERIC,
      id: "mySeis",
      status: "draft",
      authorUid: UID.owner,
      createdAt: now() - 1000,
    };
    await assertSucceeds(setDoc(ref("owner", "mySeis"), v2.DeviceTypeSchema.parse(sampled)));
    const fork = {
      ...deviceType("myFork", "draft", UID.owner),
      forkedFrom: { id: "munra", version: 2 },
    };
    await assertSucceeds(setDoc(ref("owner", "myFork"), fork));
    await assertFails(
      setDoc(ref("owner", "badFork"), {
        ...deviceType("badFork", "draft", UID.owner),
        forkedFrom: { id: "munra" },
      }),
    );
  });
});

describeEmu("catalogue: feedback", () => {
  const fb = (who: Who, typeId: string, id: string) =>
    doc(fsAs(env, who), `deviceTypes/${typeId}/feedback/${id}`);

  it("a signed-in reader comments or reports; anonymous cannot read or write", async () => {
    await assertSucceeds(
      setDoc(fb("owner", "commType", "fb1"), feedback("fb1", "commType", UID.owner)),
    );
    await assertSucceeds(
      setDoc(
        fb("viewer", "inReview", "fb2"),
        feedback("fb2", "inReview", UID.viewer, { kind: "comment" }),
      ),
    );
    await assertSucceeds(
      getDocs(query(collection(fsAs(env, "owner"), "deviceTypes/inReview/feedback"), limit(100))),
    );
    await assertFails(
      getDocs(query(collection(fsAs(env, "anon"), "deviceTypes/inReview/feedback"), limit(100))),
    );
    await assertFails(
      setDoc(fb("anon", "commType", "fb3"), feedback("fb3", "commType", UID.owner)),
    );
  });

  it("refuses feedback on an unreadable draft, in another's name, resolved, or too long", async () => {
    await assertFails(setDoc(fb("owner", "myDraft", "fb4"), feedback("fb4", "myDraft", UID.owner)));
    await assertFails(
      setDoc(fb("owner", "commType", "fb5"), feedback("fb5", "commType", UID.viewer)),
    );
    await assertFails(
      setDoc(
        fb("owner", "commType", "fb6"),
        feedback("fb6", "commType", UID.owner, { resolved: true }),
      ),
    );
    await assertFails(
      setDoc(
        fb("owner", "commType", "fb7"),
        feedback("fb7", "commType", UID.owner, { body: "x".repeat(2001) }),
      ),
    );
  });

  it("only the type's author or an admin resolves; nobody edits the text or deletes but admins", async () => {
    await assertFails(updateDoc(fb("owner", "inReview", "fbSeed"), { resolved: true }));
    await assertFails(updateDoc(fb("stranger", "inReview", "fbSeed"), { body: "Edited" }));
    await assertSucceeds(updateDoc(fb("stranger", "inReview", "fbSeed"), { resolved: true }));
    await assertFails(deleteDoc(fb("stranger", "inReview", "fbSeed")));
    await assertSucceeds(deleteDoc(fb("admin", "inReview", "fbSeed")));
  });
});

describeEmu("catalogue: an author cannot remove an admin's labels", () => {
  // One document for seeding and rewriting: the fixture stamps createdAt from the clock.
  const base = deviceType("labelled", "community", UID.stranger);
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "deviceTypes/labelled"), {
        ...base,
        labels: ["needsReview"],
      });
    });
  });

  it("withdrawing to draft keeps the labels; rewriting or deleting the draft cannot drop them", async () => {
    await assertSucceeds(updateDoc(ref("stranger", "labelled"), { status: "draft" }));
    const clean = { ...base, status: "draft" };
    await assertFails(setDoc(ref("stranger", "labelled"), clean));
    await assertSucceeds(
      setDoc(ref("stranger", "labelled"), {
        ...clean,
        version: 2,
        name: "Fixed",
        labels: ["needsReview"],
      }),
    );
    await assertFails(deleteDoc(ref("stranger", "labelled")));
    await assertSucceeds(deleteDoc(ref("admin", "labelled")));
  });
});

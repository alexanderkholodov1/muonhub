/**
 * Rules v2 — end-to-end ownership transfer and member removal across both databases
 * (spec 0084 FR8, FR15; acceptance criterion CA5).
 *
 * The transfer goes through an offer its recipient accepts; custody and deletion are spec 0106.
 */
import { afterAll, beforeAll, beforeEach, it, describe } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import {
  NEW_STREAM_1,
  NEW_STREAM_2,
  DEV_PRIV,
  SESSION_OPEN,
  ST_PRIV,
  S_PRIV,
  UID,
  dbAs,
  emulatorOn,
  device,
  fsAs,
  initEnv,
  lastMinute,
  member,
  minute,
  minuteKey,
  now,
  offer,
  seed,
  session,
  stream,
  streamStation,
  transfer,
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

const TID = "xferHandoverJ3kPq8WsRb5TnXc";

async function offerToRecipient(): Promise<void> {
  await assertSucceeds(
    setDoc(
      doc(fsAs(env, "owner"), `ownershipOffers/${ST_PRIV}`),
      offer(ST_PRIV, UID.owner, UID.recipient),
    ),
  );
  await assertSucceeds(
    dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}/pendingOwner`).set(UID.recipient),
  );
}

function acceptBatch(who: Who, from: string, to: string, tid = TID) {
  const fs = fsAs(env, who);
  const b = writeBatch(fs);
  b.set(doc(fs, `ownershipTransfers/${tid}`), transfer(tid, ST_PRIV, from, to));
  b.update(doc(fs, `stations/${ST_PRIV}`), { ownerUid: to, transferId: tid, updatedAt: now() });
  b.delete(doc(fs, `ownershipOffers/${ST_PRIV}`));
  return b.commit();
}

const claim = (who: Who, uid: string) =>
  dbAs(env, who)
    .ref(`stationAccess/${ST_PRIV}`)
    .update({ ownerUid: uid, pendingOwner: null, editors: null, viewers: null });

async function transferToRecipient(): Promise<void> {
  await offerToRecipient();
  await assertSucceeds(acceptBatch("recipient", UID.owner, UID.recipient));
  await assertSucceeds(claim("recipient", UID.recipient));
}

const writeMinute = (who: Who, ts = lastMinute()) =>
  dbAs(env, who)
    .ref(`minutes/${S_PRIV}/${minuteKey(ts)}`)
    .set(minute(ts));

describeEmu("ownership transfer — former owner loses every right", () => {
  it("denies the former owner writing the station", async () => {
    await transferToRecipient();
    await assertFails(
      updateDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}`), { name: "Still mine" }),
    );
    await assertFails(deleteDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}`)));
  });
  it("denies the former owner managing members", async () => {
    await transferToRecipient();
    await assertFails(
      setDoc(
        doc(fsAs(env, "owner"), `stations/${ST_PRIV}/members/${UID.stranger}`),
        member(UID.stranger, "editor", UID.owner),
      ),
    );
    await assertFails(
      deleteDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}/members/${UID.editor}`)),
    );
  });
  it("denies the former owner writing the mirror", async () => {
    await transferToRecipient();
    const db = dbAs(env, "owner");
    await assertFails(db.ref(`stationAccess/${ST_PRIV}/public`).set(true));
    await assertFails(db.ref(`stationAccess/${ST_PRIV}/editors/${UID.owner}`).set(true));
    await assertFails(db.ref(`stationAccess/${ST_PRIV}/ownerUid`).set(UID.owner));
  });
  it("denies the former owner writing or reading minutes", async () => {
    await transferToRecipient();
    await assertFails(writeMinute("owner"));
    await assertFails(dbAs(env, "owner").ref(`minutes/${S_PRIV}`).once("value"));
  });
  it("denies the former owner registering new streams for the station", async () => {
    await transferToRecipient();
    await assertFails(
      dbAs(env, "owner").ref(`streamStation/${NEW_STREAM_2}`).set(streamStation(ST_PRIV, now())),
    );
  });
  it("denies the former owner re-running the transfer back to themselves", async () => {
    await transferToRecipient();
    const fs = fsAs(env, "owner");
    const back = "xferTakebackV6dLm2YzHe9QgAo";
    const b = writeBatch(fs);
    b.set(doc(fs, `ownershipTransfers/${back}`), transfer(back, ST_PRIV, UID.recipient, UID.owner));
    b.update(doc(fs, `stations/${ST_PRIV}`), { ownerUid: UID.owner, transferId: back });
    await assertFails(b.commit());
  });
});

describeEmu("ownership transfer — the new owner takes over", () => {
  it("the new owner renames the station and manages members", async () => {
    await transferToRecipient();
    const fs = fsAs(env, "recipient");
    await assertSucceeds(updateDoc(doc(fs, `stations/${ST_PRIV}`), { name: "Handed over" }));
    await assertSucceeds(
      setDoc(
        doc(fs, `stations/${ST_PRIV}/members/${UID.stranger}`),
        member(UID.stranger, "viewer", UID.recipient),
      ),
    );
    await assertSucceeds(
      dbAs(env, "recipient").ref(`stationAccess/${ST_PRIV}/viewers/${UID.stranger}`).set(true),
    );
  });
  it("the agent writes again only after the new owner re-adds it from the Firestore members", async () => {
    await transferToRecipient();
    await assertSucceeds(writeMinute("recipient"));
    await assertFails(writeMinute("agent", lastMinute() - 120_000));
    await assertSucceeds(
      dbAs(env, "recipient").ref(`stationAccess/${ST_PRIV}/editors/${UID.agent}`).set(true),
    );
    await assertSucceeds(writeMinute("agent", lastMinute() - 120_000));
  });
  it("the new owner re-homes the device and starts a stream", async () => {
    await transferToRecipient();
    const fs = fsAs(env, "recipient");
    await assertSucceeds(
      setDoc(doc(fs, `devices/${DEV_PRIV}`), device(DEV_PRIV, ST_PRIV, UID.recipient)),
    );
    const id = NEW_STREAM_1;
    await assertSucceeds(
      dbAs(env, "recipient").ref(`streamStation/${id}`).set(streamStation(ST_PRIV, now())),
    );
    await assertSucceeds(
      setDoc(doc(fs, `streams/${id}`), stream(id, ST_PRIV, DEV_PRIV, UID.recipient)),
    );
  });
  it("before claiming, the recipient has no RTDB write rights", async () => {
    await assertSucceeds(
      dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}/pendingOwner`).set(UID.recipient),
    );
    await assertFails(writeMinute("recipient"));
  });
});

describeEmu("ownership offer (spec 0106)", () => {
  it("changes nothing until accepted: the owner keeps every right and may withdraw", async () => {
    await offerToRecipient();
    await assertSucceeds(writeMinute("owner"));
    await assertSucceeds(
      dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}/viewers/${UID.stranger}`).set(true),
    );
    await assertFails(writeMinute("recipient", lastMinute() - 120_000));
    await assertFails(getDoc(doc(fsAs(env, "recipient"), `stations/${ST_PRIV}`)));
    await assertSucceeds(dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}/pendingOwner`).remove());
    await assertSucceeds(deleteDoc(doc(fsAs(env, "owner"), `ownershipOffers/${ST_PRIV}`)));
    await assertFails(acceptBatch("recipient", UID.owner, UID.recipient));
    await assertFails(claim("recipient", UID.recipient));
  });
  it("only the recipient accepts, and only for themselves", async () => {
    await offerToRecipient();
    await assertFails(acceptBatch("stranger", UID.owner, UID.stranger));
    await assertFails(acceptBatch("owner", UID.owner, UID.recipient));
    await assertFails(acceptBatch("recipient", UID.owner, UID.stranger));
  });
  it("denies accepting while leaving the offer behind", async () => {
    await offerToRecipient();
    const fs = fsAs(env, "recipient");
    const b = writeBatch(fs);
    b.set(doc(fs, `ownershipTransfers/${TID}`), transfer(TID, ST_PRIV, UID.owner, UID.recipient));
    b.update(doc(fs, `stations/${ST_PRIV}`), {
      ownerUid: UID.recipient,
      transferId: TID,
      updatedAt: now(),
    });
    await assertFails(b.commit());
  });
  it("the recipient declines in both databases; others cannot touch the offer", async () => {
    await offerToRecipient();
    await assertFails(getDoc(doc(fsAs(env, "stranger"), `ownershipOffers/${ST_PRIV}`)));
    await assertFails(deleteDoc(doc(fsAs(env, "editor"), `ownershipOffers/${ST_PRIV}`)));
    await assertSucceeds(
      dbAs(env, "recipient").ref(`stationAccess/${ST_PRIV}/pendingOwner`).remove(),
    );
    await assertSucceeds(deleteDoc(doc(fsAs(env, "recipient"), `ownershipOffers/${ST_PRIV}`)));
  });
  it("denies offers by non-owners, to nobody, or in someone else's name", async () => {
    const put = (who: Who, o: object) =>
      setDoc(doc(fsAs(env, who), `ownershipOffers/${ST_PRIV}`), o);
    await assertFails(put("editor", offer(ST_PRIV, UID.editor, UID.recipient)));
    await assertFails(put("editor", offer(ST_PRIV, UID.owner, UID.editor)));
    await assertFails(put("owner", offer(ST_PRIV, UID.owner, "ghostUser")));
    await assertFails(put("owner", offer(ST_PRIV, UID.owner, UID.owner)));
    await assertFails(
      put("owner", { ...offer(ST_PRIV, UID.owner, UID.recipient), stationName: "Another" }),
    );
  });
});

const CUSTODY = v2.CUSTODY_UID;

async function leaveToCustody(): Promise<void> {
  await assertSucceeds(
    dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}`).update({ ownerUid: CUSTODY }),
  );
  const fs = fsAs(env, "owner");
  const b = writeBatch(fs);
  b.set(doc(fs, `ownershipTransfers/${TID}`), transfer(TID, ST_PRIV, UID.owner, CUSTODY));
  b.update(doc(fs, `stations/${ST_PRIV}`), {
    ownerUid: CUSTODY,
    transferId: TID,
    updatedAt: now(),
  });
  await assertSucceeds(b.commit());
}

describeEmu("custody (spec 0106 FR3)", () => {
  it("only the owner leaves a station to custody", async () => {
    await assertFails(
      dbAs(env, "editor").ref(`stationAccess/${ST_PRIV}`).update({ ownerUid: CUSTODY }),
    );
    const fs = fsAs(env, "editor");
    const b = writeBatch(fs);
    b.set(doc(fs, `ownershipTransfers/${TID}`), transfer(TID, ST_PRIV, UID.owner, CUSTODY));
    b.update(doc(fs, `stations/${ST_PRIV}`), { ownerUid: CUSTODY, transferId: TID });
    await assertFails(b.commit());
  });
  it("editors keep recording; the former owner has no right left", async () => {
    await leaveToCustody();
    await assertSucceeds(writeMinute("agent"));
    await assertFails(writeMinute("owner", lastMinute() - 120_000));
    await assertFails(updateDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}`), { name: "Mine" }));
    await assertFails(claim("owner", UID.owner));
  });
  it("admins act as owner of custody stations only", async () => {
    const rename = (who: Who) =>
      updateDoc(doc(fsAs(env, who), `stations/${ST_PRIV}`), { name: "Kept by MuonHub" });
    await assertFails(rename("admin"));
    await assertFails(dbAs(env, "admin").ref(`stationAccess/${ST_PRIV}/public`).set(true));
    await leaveToCustody();
    await assertSucceeds(rename("admin"));
    await assertFails(rename("stranger"));
    await assertFails(
      dbAs(env, "stranger").ref(`stationAccess/${ST_PRIV}/pendingOwner`).set(UID.stranger),
    );
    await assertFails(claim("admin", UID.admin));
  });
  it("an admin offers a custody station and its recipient accepts", async () => {
    await leaveToCustody();
    await assertSucceeds(
      setDoc(
        doc(fsAs(env, "admin"), `ownershipOffers/${ST_PRIV}`),
        offer(ST_PRIV, CUSTODY, UID.recipient),
      ),
    );
    await assertSucceeds(
      dbAs(env, "admin").ref(`stationAccess/${ST_PRIV}/pendingOwner`).set(UID.recipient),
    );
    await assertSucceeds(
      acceptBatch("recipient", CUSTODY, UID.recipient, "xferFromCustodyP4kWq8Zr"),
    );
    await assertSucceeds(claim("recipient", UID.recipient));
    await assertSucceeds(writeMinute("recipient"));
  });
  it("an offer made before leaving is still accepted afterwards", async () => {
    await offerToRecipient();
    await leaveToCustody();
    await assertSucceeds(
      acceptBatch("recipient", CUSTODY, UID.recipient, "xferFromCustodyP4kWq8Zr"),
    );
    await assertSucceeds(claim("recipient", UID.recipient));
  });
});

describeEmu("admins/{uid} mirror (spec 0106 FR4)", () => {
  it("only admins write it; a user reads their own entry", async () => {
    await assertFails(dbAs(env, "stranger").ref(`admins/${UID.stranger}`).set(true));
    await assertFails(dbAs(env, "owner").ref(`admins/${UID.admin}`).remove());
    await assertFails(dbAs(env, "owner").ref("admins").once("value"));
    await assertSucceeds(dbAs(env, "owner").ref(`admins/${UID.owner}`).once("value"));
    await assertSucceeds(dbAs(env, "admin").ref(`admins/${UID.owner}`).set(true));
    await assertFails(dbAs(env, "admin").ref(`admins/${UID.viewer}`).set("yes"));
  });
});

describeEmu("deleted station (spec 0106 FR5)", () => {
  const removeMirror = () =>
    dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}`).update({
      ownerUid: CUSTODY,
      pendingOwner: UID.owner,
      public: false,
      editors: null,
      viewers: null,
    });
  const mark = (who: Who, extra: object = {}) =>
    updateDoc(doc(fsAs(env, who), `stations/${ST_PRIV}`), {
      deletedAt: now(),
      visibility: "private",
      updatedAt: now(),
      ...extra,
    });

  it("no client writes its series or documents; the owner restores it", async () => {
    await assertFails(mark("editor"));
    await assertSucceeds(removeMirror());
    await assertSucceeds(mark("owner"));
    for (const who of ["owner", "agent", "editor"] as const) {
      await assertFails(writeMinute(who));
      await assertFails(
        setDoc(doc(fsAs(env, who), `streams/${S_PRIV}/sessions/sessX`), session(S_PRIV, "sessX")),
      );
    }
    await assertFails(updateDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}`), { name: "X" }));
    await assertFails(claim("editor", UID.editor));
    await assertSucceeds(claim("owner", UID.owner));
    await assertSucceeds(
      updateDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}`), {
        deletedAt: deleteField(),
        updatedAt: now(),
      }),
    );
    await assertSucceeds(writeMinute("owner"));
  });
  it("denies deleting it with an offer pending, as public, or removing the document", async () => {
    await assertFails(mark("owner", { visibility: "public" }));
    await assertFails(deleteDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}`)));
    await offerToRecipient();
    await assertFails(mark("owner"));
  });
});

describeEmu("removed editor", () => {
  async function removeEditor(): Promise<void> {
    // Mirror first, then Firestore.
    await assertSucceeds(
      dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}/editors/${UID.editor}`).remove(),
    );
    await assertSucceeds(
      deleteDoc(doc(fsAs(env, "owner"), `stations/${ST_PRIV}/members/${UID.editor}`)),
    );
  }

  it("a removed editor can no longer write minutes, live events, or status", async () => {
    await removeEditor();
    await assertFails(writeMinute("editor"));
    await assertFails(dbAs(env, "editor").ref(`live/${S_PRIV}/events/k1`).set({ t: now(), a: 1 }));
    await assertFails(
      dbAs(env, "editor").ref(`status/${S_PRIV}`).set({ lastSeenAt: now(), agentOnline: true }),
    );
  });
  it("a removed editor can no longer write Firestore metadata or read the stream", async () => {
    await removeEditor();
    const fs = fsAs(env, "editor");
    await assertFails(
      setDoc(doc(fs, `streams/${S_PRIV}/sessions/sessX`), session(S_PRIV, "sessX")),
    );
    await assertFails(
      updateDoc(doc(fs, `streams/${S_PRIV}/sessions/${SESSION_OPEN}`), {
        "counters.completeMinutes": 99,
      }),
    );
    await assertFails(updateDoc(doc(fs, `stations/${ST_PRIV}`), { name: "Still here" }));
    await assertFails(dbAs(env, "editor").ref(`minutes/${S_PRIV}`).once("value"));
  });
  it("revoking the agent account stops its writes", async () => {
    await assertSucceeds(
      dbAs(env, "owner").ref(`stationAccess/${ST_PRIV}/editors/${UID.agent}`).remove(),
    );
    await assertFails(writeMinute("agent"));
  });
});

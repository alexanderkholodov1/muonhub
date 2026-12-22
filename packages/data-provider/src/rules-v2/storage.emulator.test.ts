/** Rules v2 — complete recordings and the space they use (spec 0108 CA1). */
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  Bytes,
  deleteDoc,
  doc,
  getDoc,
  increment,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
  type WriteBatch,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import {
  S_OTHER,
  S_PRIV,
  ST_OTHER,
  ST_PRIV,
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

const PIECE = "1790000000000-sess1";

interface Options {
  who?: Who;
  id?: string;
  bytes?: number;
  /** Size declared in the piece. */
  declared?: number;
  /** What each counter is moved by. */
  station?: number;
  person?: number;
  total?: number;
  payer?: string;
  streamId?: string;
  sid?: string;
  skip?: "station" | "person" | "total" | "contents";
  /** Adds the writes to this batch instead of sending them. */
  into?: WriteBatch;
  fs?: Firestore;
}

function put(o: Options = {}): Promise<void> {
  const bytes = o.bytes ?? 1000;
  const declared = o.declared ?? bytes;
  const streamId = o.streamId ?? S_PRIV;
  const sid = o.sid ?? ST_PRIV;
  const payer = o.payer ?? UID.owner;
  const id = o.id ?? PIECE;
  const fs = o.fs ?? fsAs(env, o.who ?? "agent");
  const updatedAt = now();
  const b = o.into ?? writeBatch(fs);
  const piece: v2.RawPiece = {
    schemaVersion: 2,
    id,
    streamId,
    sessionId: "sess1",
    fromTs: updatedAt - 60_000,
    toTs: updatedAt - 1000,
    lines: 10,
    minutes: 1,
    bytes: declared,
    sha256: "a".repeat(64),
    createdAt: updatedAt,
  };
  b.set(doc(fs, `streams/${streamId}/raw/${id}`), piece);
  if (o.skip !== "contents")
    b.set(doc(fs, `streams/${streamId}/raw/${id}/contents/v1`), {
      data: Bytes.fromUint8Array(new Uint8Array(bytes)),
    });
  if (o.skip !== "station")
    b.set(
      doc(fs, `stationStorage/${sid}`),
      {
        schemaVersion: 2,
        stationId: sid,
        payer,
        bytes: increment(o.station ?? declared),
        trashBytes: increment(0),
        lastStream: streamId,
        lastPiece: id,
        updatedAt,
      },
      { merge: true },
    );
  if (o.skip !== "person")
    b.set(
      doc(fs, `storageUse/${payer}`),
      { uid: payer, bytes: increment(o.person ?? declared), updatedAt },
      { merge: true },
    );
  if (o.skip !== "total")
    b.set(
      doc(fs, "storageTotals/all"),
      { bytes: increment(o.total ?? declared), stationId: sid, updatedAt },
      { merge: true },
    );
  return o.into === undefined ? b.commit() : Promise.resolve();
}

async function plant(path: string, data: object): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, path), data);
  });
}

function toTrash(who: Who, moveCounters = true): Promise<void> {
  const fs = fsAs(env, who);
  const updatedAt = now();
  const b = writeBatch(fs);
  b.update(doc(fs, `streams/${S_PRIV}/raw/${PIECE}`), { trashedAt: updatedAt });
  if (moveCounters) {
    b.update(doc(fs, `stationStorage/${ST_PRIV}`), {
      bytes: increment(-1000),
      trashBytes: increment(1000),
      lastPiece: PIECE,
      updatedAt,
    });
    b.update(doc(fs, `storageUse/${UID.owner}`), { bytes: increment(-1000), updatedAt });
    b.update(doc(fs, "storageTotals/all"), { stationId: ST_PRIV, updatedAt });
  }
  return b.commit();
}

describeEmu("raw pieces and counters", () => {
  it("the agent and the owner store pieces; the counters follow", async () => {
    await assertSucceeds(put());
    await assertSucceeds(put({ who: "owner", id: "1790000000001-sess1" }));
    await assertSucceeds(getDoc(doc(fsAs(env, "viewer"), `streams/${S_PRIV}/raw/${PIECE}`)));
    await assertSucceeds(
      getDoc(doc(fsAs(env, "viewer"), `streams/${S_PRIV}/raw/${PIECE}/contents/v1`)),
    );
  });
  it("denies viewers, strangers and visitors", async () => {
    for (const who of ["viewer", "stranger", "anon"] as const) await assertFails(put({ who }));
    await assertSucceeds(put());
    for (const who of ["stranger", "anon"] as const)
      await assertFails(getDoc(doc(fsAs(env, who), `streams/${S_PRIV}/raw/${PIECE}/contents/v1`)));
  });
  it("accepts the largest piece and denies a larger one", async () => {
    await assertSucceeds(put({ bytes: v2.RAW_PIECE_MAX_BYTES }));
    await assertFails(put({ id: "1790000000001-sess1", bytes: v2.RAW_PIECE_MAX_BYTES + 1 }));
  });
  it("denies a false size, missing contents, and any counter skipped or forged", async () => {
    await assertFails(put({ bytes: 5000, declared: 10 }));
    for (const skip of ["contents", "station", "person", "total"] as const)
      await assertFails(put({ skip }));
    await assertFails(put({ station: 1 }));
    await assertFails(put({ person: 1 }));
    await assertFails(put({ total: 1 }));
    await assertFails(put({ station: 1, person: 1, total: 1 }));
    // The same once the counters exist.
    await assertSucceeds(put());
    for (const skip of ["station", "person", "total"] as const)
      await assertFails(put({ id: "1790000000001-sess1", skip }));
    await assertFails(put({ id: "1790000000001-sess1", person: 0 }));
  });
  it("denies charging someone else, or counting it in another station", async () => {
    await assertFails(put({ payer: UID.stranger }));
    await assertFails(put({ sid: ST_OTHER, payer: UID.stranger }));
    await assertFails(put({ streamId: S_OTHER, sid: ST_PRIV }));
  });
  it("denies two stations in one batch, which would count only one of them", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`stations/${ST_OTHER}`).update({ ownerUid: UID.owner });
    });
    const fs = fsAs(env, "owner");
    const both = writeBatch(fs);
    await put({ fs, into: both });
    await put({ fs, into: both, sid: ST_OTHER, streamId: S_OTHER, skip: "person" });
    await assertFails(both.commit());
    await assertSucceeds(put({ who: "owner" }));
    await assertSucceeds(put({ who: "owner", sid: ST_OTHER, streamId: S_OTHER }));
  });
  it("denies overwriting or deleting a piece", async () => {
    await assertSucceeds(put());
    await assertFails(put());
    await assertFails(deleteDoc(doc(fsAs(env, "owner"), `streams/${S_PRIV}/raw/${PIECE}`)));
  });
  it("enforces the person's space, the raised limit and the total", async () => {
    const use = { uid: UID.owner, bytes: v2.PERSON_SPACE_BYTES - 999, updatedAt: now() };
    await plant(`storageUse/${UID.owner}`, use);
    await assertFails(put());
    await assertFails(
      updateDoc(doc(fsAs(env, "owner"), `storageUse/${UID.owner}`), {
        limitBytes: 5e8,
        updatedAt: now(),
      }),
    );
    await assertSucceeds(
      updateDoc(doc(fsAs(env, "admin"), `storageUse/${UID.owner}`), {
        limitBytes: 2e8,
        updatedAt: now(),
      }),
    );
    await assertSucceeds(put());
    await plant("storageTotals/all", {
      bytes: v2.TOTAL_SPACE_BYTES - 999,
      stationId: ST_PRIV,
      updatedAt: now(),
    });
    await assertFails(put({ id: "1790000000001-sess1" }));
  });
  it("denies moving a counter on its own", async () => {
    await assertSucceeds(put());
    const change = (who: Who, path: string, data: object) =>
      updateDoc(doc(fsAs(env, who), path), { ...data, updatedAt: now() });
    await assertFails(change("owner", `storageUse/${UID.owner}`, { bytes: 0 }));
    await assertFails(change("stranger", `storageUse/${UID.owner}`, { bytes: 5000 }));
    await assertFails(change("owner", `stationStorage/${ST_PRIV}`, { bytes: 0 }));
    await assertFails(change("owner", "storageTotals/all", { bytes: 0 }));
    await assertFails(change("owner", `stationStorage/${ST_PRIV}`, { payer: UID.stranger }));
  });
});

describeEmu("trash", () => {
  it("only the owner moves a piece to the trash, with its counters", async () => {
    await assertSucceeds(put());
    await assertFails(toTrash("agent"));
    await assertFails(toTrash("owner", false));
    await assertSucceeds(toTrash("owner"));
  });
});

describeEmu("recording mode", () => {
  const set = (who: Who, data: object) => updateDoc(doc(fsAs(env, who), `streams/${S_PRIV}`), data);
  it("the owner and editors choose; nobody else", async () => {
    const complete = { recording: "complete", recordingSince: now() };
    await assertSucceeds(set("editor", complete));
    await assertSucceeds(set("owner", complete));
    await assertFails(set("viewer", complete));
    await assertFails(set("stranger", complete));
    await assertFails(set("owner", { recording: "other" }));
  });
});

/** Spec 0109 FR2. */
describeEmu("own project", () => {
  const link = (over: object = {}) => ({
    uid: UID.owner,
    kind: "firebase",
    apiKey: "AIzaSyExample0123456789",
    projectId: "my-muons",
    updatedAt: now(),
    ...over,
  });
  const at = (who: Who) => doc(fsAs(env, who), `ownStorage/${UID.owner}`);
  it("only its person reads and writes it, and it holds no password", async () => {
    await assertFails(setDoc(at("owner"), link({ password: "x" })));
    await assertFails(setDoc(at("owner"), link({ projectId: "https://evil.example" })));
    await assertSucceeds(setDoc(at("owner"), link()));
    for (const who of ["stranger", "agent", "admin", "anon"] as const) {
      await assertFails(getDoc(at(who)));
      await assertFails(setDoc(at(who), link()));
    }
    await assertSucceeds(deleteDoc(at("owner")));
  });
});

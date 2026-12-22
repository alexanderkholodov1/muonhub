/**
 * Rules v2 — history streams (spec 0103 FR4, FR6): a stream filled from files may take a `since`
 * before its creation; live streams keep the 7-day bound; the flag and the origin cannot be added
 * later. Real client identities with negative cases (ADR-009).
 */
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import {
  DEV_OTHER,
  DEV_PRIV,
  DEV_PUB,
  NEW_STREAM_1,
  NEW_STREAM_2,
  ST_OTHER,
  ST_PRIV,
  ST_PUB,
  S_PRIV,
  UID,
  dbAs,
  emulatorOn,
  fsAs,
  initEnv,
  minute,
  minuteKey,
  seed,
  session,
  stream,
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

const YEAR_2021 = Date.UTC(2021, 5, 1);
const OLD_MINUTE = Date.UTC(2021, 5, 1, 12, 0);
const SHA = "a".repeat(64);

const mapping = (who: Who, streamId: string, value: object) =>
  dbAs(env, who).ref(`streamStation/${streamId}`).set(value);

describeEmu("history streams — Realtime Database mirror", () => {
  it("an editor registers a history stream with an old `since`, and old minutes are accepted", async () => {
    await assertSucceeds(
      mapping("agent", NEW_STREAM_1, { stationId: ST_PRIV, since: YEAR_2021, history: true }),
    );
    await assertSucceeds(
      dbAs(env, "agent")
        .ref(`minutes/${NEW_STREAM_1}/${minuteKey(OLD_MINUTE)}`)
        .set(minute(OLD_MINUTE)),
    );
    // Still nothing before its own `since`.
    const before = YEAR_2021 - 60_000;
    await assertFails(
      dbAs(env, "agent")
        .ref(`minutes/${NEW_STREAM_1}/${minuteKey(before)}`)
        .set(minute(before)),
    );
  });
  it("a live stream (no flag) keeps the 7-day bound", async () => {
    await assertFails(mapping("owner", NEW_STREAM_1, { stationId: ST_PRIV, since: YEAR_2021 }));
    await assertFails(
      mapping("owner", NEW_STREAM_1, { stationId: ST_PRIV, since: YEAR_2021, history: false }),
    );
  });
  it("a history `since` before 2010 or in the future is refused; viewers register nothing", async () => {
    const at = (since: number) => ({ stationId: ST_PRIV, since, history: true });
    await assertFails(mapping("owner", NEW_STREAM_1, at(Date.UTC(2009, 11, 31))));
    await assertFails(mapping("owner", NEW_STREAM_1, at(Date.now() + 3_600_000)));
    await assertFails(mapping("viewer", NEW_STREAM_2, at(YEAR_2021)));
  });
  it("the flag cannot be added to an existing stream, nor its `since` moved back", async () => {
    await assertFails(dbAs(env, "owner").ref(`streamStation/${S_PRIV}/history`).set(true));
    await assertFails(dbAs(env, "owner").ref(`streamStation/${S_PRIV}/since`).set(YEAR_2021));
  });
});

describeEmu("history streams — Firestore", () => {
  const streamRef = (who: Who, id: string) => doc(fsAs(env, who), `streams/${id}`);
  it("a stream may be created with origin import; no other origin", async () => {
    const s = stream(NEW_STREAM_1, ST_PRIV, DEV_PRIV, UID.owner);
    await assertFails(setDoc(streamRef("owner", NEW_STREAM_1), { ...s, origin: "live" }));
    await assertSucceeds(setDoc(streamRef("owner", NEW_STREAM_1), { ...s, origin: "import" }));
  });
  it("the origin cannot be added or removed later", async () => {
    await assertFails(updateDoc(streamRef("owner", S_PRIV), { origin: "import" }));
  });
  it("a session may carry a valid import origin, never a file name", async () => {
    const ref = (id: string) => doc(fsAs(env, "agent"), `streams/${S_PRIV}/sessions/${id}`);
    const base = session(S_PRIV, "impA");
    await assertSucceeds(
      setDoc(ref("impA"), {
        ...base,
        importOrigin: { format: "v5-bridge", fileSha256: SHA, anchor: "line" },
      }),
    );
    const bad = [
      { format: "v5-bridge", fileSha256: "not-a-hash", anchor: "line" },
      { format: "csv", fileSha256: SHA, anchor: "line" },
      { format: "v5-bridge", fileSha256: SHA, anchor: "line", fileName: "lab-2024.log" },
    ];
    for (const [i, importOrigin] of bad.entries()) {
      const id = `impBad${i}`;
      await assertFails(setDoc(ref(id), { ...session(S_PRIV, id), importOrigin }));
    }
  });
});

/** Spec 0110 FR3: an imported recording moves between places of the same owner. */
describeEmu("moving an imported recording", () => {
  const S = NEW_STREAM_1;
  const link = (who: Who, to: string) => dbAs(env, who).ref(`streamStation/${S}/stationId`).set(to);
  const move = (who: Who, stationId: string, deviceId: string, id = S) =>
    updateDoc(doc(fsAs(env, who), `streams/${id}`), { stationId, deviceId });
  beforeEach(async () => {
    await assertSucceeds(
      mapping("owner", S, { stationId: ST_PRIV, since: YEAR_2021, history: true }),
    );
    await assertSucceeds(
      setDoc(doc(fsAs(env, "owner"), `streams/${S}`), {
        ...stream(S, ST_PRIV, DEV_PRIV, UID.owner),
        origin: "import",
      }),
    );
  });
  it("the owner moves it between their places, with a device of the new place", async () => {
    await assertSucceeds(link("owner", ST_PUB));
    await assertFails(move("owner", ST_PUB, DEV_PRIV));
    await assertSucceeds(move("owner", ST_PUB, DEV_PUB));
  });
  it("nobody else moves it, and it never goes to another person's place", async () => {
    for (const who of ["agent", "viewer", "stranger", "anon"] as const) {
      await assertFails(link(who, ST_PUB));
      await assertFails(move(who, ST_PUB, DEV_PUB));
    }
    await assertFails(link("owner", ST_OTHER));
    await assertFails(move("owner", ST_OTHER, DEV_OTHER));
  });
  it("a live stream never moves, and a move changes nothing else", async () => {
    await assertFails(dbAs(env, "owner").ref(`streamStation/${S_PRIV}/stationId`).set(ST_PUB));
    await assertFails(move("owner", ST_PUB, DEV_PUB, S_PRIV));
    await assertFails(
      mapping("owner", S, { stationId: ST_PUB, since: YEAR_2021 - 1, history: true }),
    );
    await assertFails(mapping("owner", S, { stationId: ST_PUB, since: YEAR_2021 }));
    await assertFails(dbAs(env, "owner").ref(`streamStation/${S}`).remove());
  });
});

/**
 * Rules v2 — sampled streams (spec 0097 FR12, CA11): `sampledMinutes/{streamId}/{ts}` and
 * `seismicEvents/{streamId}/{key}`: write-once, same access as `minutes`, every field validated,
 * warm-up minutes carry no band values (absent, never 0).
 */
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  S_PRIV,
  S_PUB,
  dbAs,
  emulatorOn,
  initEnv,
  lastMinute,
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

const recipe = { id: "seismic-minute-features", version: 1 };
const channel = (i: number, over: object = {}) => ({
  channel: i,
  samples: 6000,
  mean: 2048,
  rms: 2.5,
  peak: 9,
  min: 2039,
  max: 2058,
  bandRms: 1.1,
  triggers: 0,
  warmup: false,
  ...over,
});
const sampled = (ts: number, over: object = {}) => ({
  schemaVersion: 2,
  ts,
  sessionId: "sessSeis",
  recipe,
  rateHz: 100,
  unit: "count",
  channels: [channel(0), channel(1), channel(2)],
  ...over,
});
const writeSampled = (who: Who, streamId: string, ts: number, value: object = sampled(ts)) =>
  dbAs(env, who)
    .ref(`sampledMinutes/${streamId}/${String(ts)}`)
    .set(value);

const event = (onsetTs: number, over: object = {}) => ({
  schemaVersion: 2,
  sessionId: "sessSeis",
  recipe,
  channel: 0,
  onsetTs,
  endTs: onsetTs + 3000,
  durationMs: 3000,
  peak: 41.5,
  maxRatio: 6.3,
  truncated: false,
  ...over,
});
const writeEvent = (who: Who, streamId: string, onsetTs: number, value: object = event(onsetTs)) =>
  dbAs(env, who)
    .ref(`seismicEvents/${streamId}/${String(onsetTs)}c0`)
    .set(value);

describeEmu("sampledMinutes/{streamId}/{ts}", () => {
  for (const who of ["owner", "editor", "agent"] as const) {
    it(`${who} writes a complete sampled minute`, async () => {
      await assertSucceeds(writeSampled(who, S_PRIV, lastMinute()));
    });
  }
  for (const who of ["viewer", "stranger", "admin", "anon"] as const) {
    it(`denies ${who} writing`, async () => {
      await assertFails(writeSampled(who, S_PRIV, lastMinute()));
    });
  }
  it("is write-once", async () => {
    const ts = lastMinute();
    await assertSucceeds(writeSampled("agent", S_PRIV, ts));
    await assertFails(writeSampled("agent", S_PRIV, ts, sampled(ts, { rateHz: 99 })));
    await assertFails(
      dbAs(env, "owner")
        .ref(`sampledMinutes/${S_PRIV}/${String(ts)}`)
        .remove(),
    );
  });
  it("accepts a warm-up channel without band values and refuses 0 in their place", async () => {
    const ts = lastMinute();
    const warm = { ...channel(0), warmup: true };
    delete (warm as { bandRms?: number }).bandRms;
    delete (warm as { triggers?: number }).triggers;
    await assertSucceeds(writeSampled("agent", S_PRIV, ts, sampled(ts, { channels: [warm] })));
    await assertFails(
      writeSampled(
        "agent",
        S_PRIV,
        ts - 60_000,
        sampled(ts - 60_000, { channels: [channel(0, { warmup: true })] }),
      ),
    );
  });
  it("refuses a partial-minute key, a mismatched ts, a future minute and unknown fields", async () => {
    const ts = lastMinute();
    await assertFails(writeSampled("agent", S_PRIV, ts + 1000, sampled(ts + 1000)));
    await assertFails(writeSampled("agent", S_PRIV, ts, sampled(ts - 60_000)));
    await assertFails(writeSampled("agent", S_PRIV, ts + 600_000, sampled(ts + 600_000)));
    await assertFails(writeSampled("agent", S_PRIV, ts, sampled(ts, { extra: 1 })));
    await assertFails(writeSampled("agent", S_PRIV, ts, sampled(ts, { unit: "m/s" })));
    await assertFails(
      writeSampled("agent", S_PRIV, ts, sampled(ts, { channels: [channel(0, { rms: -1 })] })),
    );
  });
  it("is readable by members and nobody else", async () => {
    const ts = lastMinute();
    await assertSucceeds(writeSampled("agent", S_PRIV, ts));
    for (const who of ["owner", "editor", "viewer"] as const) {
      await assertSucceeds(dbAs(env, who).ref(`sampledMinutes/${S_PRIV}`).get());
    }
    for (const who of ["stranger", "anon"] as const) {
      await assertFails(dbAs(env, who).ref(`sampledMinutes/${S_PRIV}`).get());
    }
  });
  it("denies the owner of another station writing into a stream", async () => {
    await assertFails(writeSampled("stranger", S_PUB, lastMinute()));
  });
});

describeEmu("seismicEvents/{streamId}/{key}", () => {
  it("the agent writes an event once; a rewrite is refused", async () => {
    const t = lastMinute() + 1234;
    await assertSucceeds(writeEvent("agent", S_PRIV, t));
    await assertFails(writeEvent("agent", S_PRIV, t, event(t, { peak: 1 })));
  });
  it("refuses a key that does not match the event, and inconsistent times", async () => {
    const t = lastMinute() + 10;
    await assertFails(writeEvent("agent", S_PRIV, t, event(t + 1)));
    await assertFails(writeEvent("agent", S_PRIV, t, event(t, { endTs: t - 1 })));
    await assertFails(writeEvent("agent", S_PRIV, t, event(t, { extra: true })));
  });
  it("viewers read, strangers and anonymous users do not", async () => {
    await assertSucceeds(dbAs(env, "viewer").ref(`seismicEvents/${S_PRIV}`).get());
    await assertFails(dbAs(env, "stranger").ref(`seismicEvents/${S_PRIV}`).get());
    await assertFails(dbAs(env, "anon").ref(`seismicEvents/${S_PRIV}`).get());
  });
  it("denies viewers writing", async () => {
    await assertFails(writeEvent("viewer", S_PRIV, lastMinute() + 5));
  });
});

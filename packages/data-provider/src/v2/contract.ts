/**
 * The behaviour matrix (spec 0113): what every operation answers in the edge cases a person can
 * reach, whatever the interface in front of it. The same cases run against the memory provider and
 * against Firebase with its rules (`contract.test.ts`, `contract.emulator.test.ts`), so an
 * interface tested with one behaves the same with the other.
 */
import type { v2 } from "@muonhub/shared";
import { mapError } from "./errors.js";
import type { DataProviderV2 } from "./interface.js";
import { newStationId, newStreamId } from "./public-station.js";

export interface ContractWorld {
  /** Two people with an account and a profile, and a visitor without one. */
  readonly ana: { readonly provider: DataProviderV2; readonly uid: string };
  readonly ben: { readonly provider: DataProviderV2; readonly uid: string };
  readonly visitor: DataProviderV2;
  /** False where the store does not evaluate permissions (the memory provider). */
  readonly rules: boolean;
}

export interface ContractCase {
  readonly area: string;
  readonly name: string;
  run(w: ContractWorld): Promise<unknown>;
  /** The value, or the code of the error. */
  readonly expected: unknown;
  /**
   * What Firebase answers when it differs: it never says whether something exists to who may not see
   * it, so "it does not exist" and "it is not yours" are one answer an interface shows as one.
   */
  readonly withRules?: unknown;
  /** The answer comes from the security rules, which the memory provider does not have. */
  readonly rulesOnly?: true;
}

let seq = 0;
const unique = (): string => `${Date.now().toString(36)}${(++seq).toString(36)}`;
const MIN = 60_000;
const lastMinute = (): number => Math.floor(Date.now() / MIN) * MIN - MIN;

const stationOf = (uid: string, over: Partial<v2.Station> = {}): v2.Station => ({
  schemaVersion: 2,
  id: newStationId(),
  ownerUid: uid,
  name: "Contract lab",
  location: { lat: -0.1963, lon: -78.4356, altitudeM: 2850, city: "Quito", countryCode: "EC" },
  publicPrecision: "approximate",
  visibility: "private",
  timezone: "America/Guayaquil",
  createdAt: Date.now() - 1000,
  updatedAt: Date.now() - 1000,
  ...over,
});

async function station(w: ContractWorld, over: Partial<v2.Station> = {}): Promise<v2.Station> {
  const s = stationOf(w.ana.uid, over);
  await w.ana.provider.createStation(s);
  return s;
}

const deviceOf = (s: v2.Station, over: Partial<v2.Device> = {}): v2.Device => ({
  schemaVersion: 2,
  id: `dev${unique()}`,
  ownerUid: s.ownerUid,
  stationId: s.id,
  deviceType: { id: "cosmicwatch-v2", version: 1 },
  label: "Detector",
  geometry: { activeAreaCm2: 25, thicknessCm: 1, material: "EJ-200", orientation: "horizontal" },
  status: "active",
  createdAt: Date.now() - 1000,
  ...over,
});

const sessionOf = (streamId: string, over: Partial<v2.Session> = {}): v2.Session => ({
  schemaVersion: 2,
  id: `ses${unique()}`,
  streamId,
  startedAt: lastMinute() - 60 * MIN,
  agentVersion: "6.0.0-test",
  deviceTypeVersion: 1,
  timeProvenance: { source: "ntp", offsetMs: 3, measuredAt: lastMinute() - 60 * MIN },
  counters: { completeMinutes: 0, discardedPartialMinutes: 0, quarantinedLines: 0, eventIdGaps: 0 },
  ...over,
});

const minuteOf = (sessionId: string, ts: number, n = 12): v2.MinuteRecord => ({
  schemaVersion: 2,
  ts,
  sessionId,
  n,
  ...(n === 0 ? {} : { amplitude: { mean: 80, min: 20, max: 300, unit: "mV" as const } }),
  liveSource: "nominal",
  quality: { eventIdGaps: 0, clockAnomalies: 0 },
});

/** A station with one detector, one stream and one open session. */
async function recording(w: ContractWorld, over: Partial<v2.Station> = {}) {
  const s = await station(w, over);
  const d = deviceOf(s);
  await w.ana.provider.createDevice(d);
  const streamId = newStreamId();
  await w.ana.provider.createStream({
    schemaVersion: 2,
    id: streamId,
    ownerUid: w.ana.uid,
    stationId: s.id,
    deviceId: d.id,
    status: "active",
    createdAt: Date.now() - 24 * 60 * MIN,
  });
  const session = sessionOf(streamId);
  await w.ana.provider.startSession(session);
  return { s, d, streamId, session };
}

/** A seismic plan over two of Ana's streams; its id is the hash of its text. */
async function planOf(w: ContractWorld): Promise<v2.NewSeismicPlan> {
  const [particle, seismic] = [await recording(w), await recording(w)];
  const protocol = JSON.stringify({ made: unique(), particleStreamId: particle.streamId });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(protocol));
  return {
    schemaVersion: 2,
    id: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    streamId: particle.streamId,
    seismicStreamId: seismic.streamId,
    protocol,
    authorUid: w.ana.uid,
  };
}

/** Runs an operation: its value (nothing as "done"), or the code of its error. */
export async function outcome(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return (await run()) ?? "done";
  } catch (error) {
    return mapError(error).code;
  }
}

const twice = async (run: () => Promise<unknown>): Promise<unknown> => {
  await run();
  return run();
};
const none = async (value: Promise<unknown>): Promise<string> =>
  (await value) === null ? "null" : "something";

type Row = [
  name: string,
  expected: unknown,
  run: (w: ContractWorld) => Promise<unknown>,
  rules?: "rules" | { readonly code: string },
];
/** What does not exist and what may not be seen are the same answer. */
const UNSEEN = { code: "permission-denied" } as const;
const area = (name: string, rows: readonly Row[]): ContractCase[] =>
  rows.map(([n, expected, run, rules]) => ({
    area: name,
    name: n,
    expected,
    run,
    ...(rules === "rules" ? { rulesOnly: true as const } : {}),
    ...(typeof rules === "object" ? { withRules: rules.code } : {}),
  }));

const EMAIL = (): string => `c${unique()}@example.org`;
const PASSWORD = "CorrectHorse123!";

export const CONTRACT: readonly ContractCase[] = [
  ...area("account", [
    [
      "a malformed email",
      "invalid-argument",
      (w) => w.visitor.createAccount("not-an-email", PASSWORD),
    ],
    [
      "a password that is too short",
      "invalid-argument",
      (w) => w.visitor.createAccount(EMAIL(), "123"),
    ],
    [
      "a wrong password",
      "invalid-credentials",
      async (w) => {
        const email = EMAIL();
        await w.visitor.createAccount(email, PASSWORD);
        await w.visitor.signOut();
        return w.visitor.signInWithEmail(email, "WrongHorse123!");
      },
    ],
    [
      "an email nobody has gives the same answer as a wrong password",
      "invalid-credentials",
      (w) => w.visitor.signInWithEmail(EMAIL(), PASSWORD),
    ],
    [
      "an email already registered",
      "already-exists",
      async (w) => {
        const email = EMAIL();
        await w.visitor.createAccount(email, PASSWORD);
        await w.visitor.signOut();
        return w.visitor.createAccount(email, PASSWORD);
      },
    ],
    [
      "the same email in capitals is the same account",
      "already-exists",
      async (w) => {
        const email = EMAIL();
        await w.visitor.createAccount(email, PASSWORD);
        await w.visitor.signOut();
        return w.visitor.createAccount(email.toUpperCase(), PASSWORD);
      },
    ],
    [
      "a password reset for an email nobody has says nothing",
      "done",
      (w) => w.visitor.sendPasswordReset(EMAIL()),
    ],
    ["signing out twice", "done", (w) => twice(() => w.visitor.signOut())],
    [
      "reading one's stations without an account",
      "unauthenticated",
      (w) => w.visitor.listMyStations(),
    ],
    [
      "a blank display name",
      "invalid-argument",
      (w) => w.ana.provider.updateDisplayName(w.ana.uid, ""),
    ],
    [
      "a display name of another person",
      "permission-denied",
      (w) => w.ana.provider.updateDisplayName(w.ben.uid, "Hacked"),
    ],
    [
      "a display name with accents, emoji and markup is kept as written",
      "José 🧪 <b>x</b> שלום",
      async (w) => {
        await w.ana.provider.updateDisplayName(w.ana.uid, "José 🧪 <b>x</b> שלום");
        return (await w.ben.provider.getPublicProfile(w.ana.uid))?.displayName;
      },
    ],
    [
      "a username nobody has",
      "null",
      (w) => none(w.ana.provider.findUidByUsername(`no${unique()}`)),
    ],
    [
      "a second profile for the same account",
      "already-exists",
      async (w) => {
        const own = (await w.ana.provider.getUser(w.ana.uid))!;
        return w.ana.provider.createUserProfile(own);
      },
    ],
  ]),
  ...area("station", [
    [
      "one that does not exist",
      "null",
      (w) => none(w.ana.provider.getStation(newStationId())),
      UNSEEN,
    ],
    [
      "the same one created twice (double click)",
      "already-exists",
      async (w) => {
        const s = await station(w);
        return w.ana.provider.createStation(s);
      },
    ],
    ["no name", "invalid-argument", (w) => station(w, { name: "" })],
    ["a name of 121 characters", "invalid-argument", (w) => station(w, { name: "x".repeat(121) })],
    [
      "a time zone that does not exist",
      "invalid-argument",
      (w) => station(w, { timezone: "Mars/Base" }),
    ],
    [
      "a latitude beyond the pole",
      "invalid-argument",
      (w) => station(w, { location: { ...stationOf("u").location, lat: 90.1 } }),
    ],
    [
      "on the pole and the date line, public",
      [90, 180],
      async (w) => {
        const at = { ...stationOf("u").location, lat: 90, lon: 180 };
        const s = await station(w, {
          location: at,
          visibility: "public",
          publicPrecision: "exact",
        });
        const p = (await w.visitor.getPublicStation(s.id))?.point;
        return [p?.lat, p?.lon];
      },
    ],
    [
      "an experiment that ends before it starts",
      "invalid-argument",
      (w) => station(w, { experiment: { description: "x", startedAt: 2000, endedAt: 1000 } }),
    ],
    [
      "a change of one that does not exist",
      "not-found",
      (w) => w.ana.provider.updateStation(newStationId(), { name: "X" }),
      UNSEEN,
    ],
    [
      "a change of nothing",
      "done",
      async (w) => {
        const s = await station(w);
        return w.ana.provider.updateStation(s.id, {});
      },
    ],
    [
      "the same change twice",
      "Other",
      async (w) => {
        const s = await station(w);
        await twice(() => w.ana.provider.updateStation(s.id, { name: "Other" }));
        return (await w.ana.provider.getStation(s.id))?.name;
      },
    ],
    [
      "a public one that turns private leaves the public list",
      "null",
      async (w) => {
        const s = await station(w, { visibility: "public" });
        await w.ana.provider.updateStation(s.id, { visibility: "private" });
        return none(w.visitor.getPublicStation(s.id));
      },
    ],
    [
      "a hidden location never reaches visitors",
      undefined,
      async (w) => {
        const s = await station(w, { visibility: "public", publicPrecision: "hidden" });
        const p = (await w.visitor.getPublicStation(s.id))!;
        return (p.point ?? p.city ?? p.countryCode) as unknown;
      },
    ],
    [
      "deleted twice",
      "done",
      async (w) => {
        const s = await station(w);
        return twice(() => w.ana.provider.deleteStation(s.id));
      },
    ],
    [
      "deleted: out of the list, and restorable",
      [0, 1],
      async (w) => {
        const s = await station(w);
        await w.ana.provider.deleteStation(s.id);
        const count = (r: { items: v2.Station[] }): number =>
          r.items.filter((x) => x.id === s.id).length;
        return [
          count(await w.ana.provider.listMyStations()),
          count(await w.ana.provider.listDeletedStations()),
        ];
      },
    ],
    [
      "restored twice, and private",
      "private",
      async (w) => {
        const s = await station(w, { visibility: "public" });
        await w.ana.provider.deleteStation(s.id);
        await twice(() => w.ana.provider.restoreStation(s.id));
        return (await w.ana.provider.getStation(s.id))?.visibility;
      },
    ],
    [
      "somebody else's private one",
      "permission-denied",
      async (w) => {
        const s = await station(w);
        return w.ben.provider.getStation(s.id);
      },
      "rules",
    ],
    [
      "somebody else's, renamed",
      "permission-denied",
      async (w) => {
        const s = await station(w, { visibility: "public" });
        return w.ben.provider.updateStation(s.id, { name: "Mine" });
      },
      "rules",
    ],
  ]),
  ...area("sharing", [
    [
      "somebody who already has it, added again",
      "already-exists",
      async (w) => {
        const s = await station(w);
        return twice(() => w.ana.provider.addMember(s.id, w.ben.uid, "viewer"));
      },
    ],
    [
      "the owner added to their own station",
      "invalid-argument",
      async (w) => {
        const s = await station(w);
        return w.ana.provider.addMember(s.id, w.ana.uid, "editor");
      },
    ],
    [
      "a role for who is not a member",
      "not-found",
      async (w) => {
        const s = await station(w);
        return w.ana.provider.changeMemberRole(s.id, w.ben.uid, "editor");
      },
    ],
    [
      "the same role again",
      "done",
      async (w) => {
        const s = await station(w);
        await w.ana.provider.addMember(s.id, w.ben.uid, "viewer");
        return w.ana.provider.changeMemberRole(s.id, w.ben.uid, "viewer");
      },
    ],
    [
      "somebody removed twice",
      "done",
      async (w) => {
        const s = await station(w);
        await w.ana.provider.addMember(s.id, w.ben.uid, "viewer");
        return twice(() => w.ana.provider.removeMember(s.id, w.ben.uid));
      },
    ],
    [
      "who leaves no longer sees it",
      0,
      async (w) => {
        const s = await station(w);
        await w.ana.provider.addMember(s.id, w.ben.uid, "viewer");
        await w.ben.provider.leaveStation(s.id);
        const shared = (await w.ben.provider.listSharedWithMe()).items;
        return shared.filter((x) => x.station.id === s.id).length;
      },
    ],
    [
      "a viewer who changes the station",
      "permission-denied",
      async (w) => {
        const s = await station(w);
        await w.ana.provider.addMember(s.id, w.ben.uid, "viewer");
        return w.ben.provider.updateStation(s.id, { name: "Mine" });
      },
      "rules",
    ],
  ]),
  ...area("ownership", [
    [
      "offered to oneself",
      "invalid-argument",
      async (w) => {
        const s = await station(w);
        return w.ana.provider.offerOwnership(s.id, w.ana.uid);
      },
    ],
    [
      "offered twice to the same person",
      "done",
      async (w) => {
        const s = await station(w);
        return twice(() => w.ana.provider.offerOwnership(s.id, w.ben.uid));
      },
    ],
    [
      "accepted without an offer",
      "permission-denied",
      async (w) => {
        const s = await station(w);
        return w.ben.provider.acceptOwnership(s.id);
      },
    ],
    [
      "accepted twice",
      true,
      async (w) => {
        const s = await station(w);
        await w.ana.provider.offerOwnership(s.id, w.ben.uid);
        await twice(() => w.ben.provider.acceptOwnership(s.id));
        return (await w.ben.provider.getStation(s.id))?.ownerUid === w.ben.uid;
      },
    ],
    [
      "an offer taken back twice",
      "done",
      async (w) => {
        const s = await station(w);
        await w.ana.provider.offerOwnership(s.id, w.ben.uid);
        return twice(() => w.ana.provider.removeOwnershipOffer(s.id));
      },
    ],
    [
      "accepted after it was taken back",
      "permission-denied",
      async (w) => {
        const s = await station(w);
        await w.ana.provider.offerOwnership(s.id, w.ben.uid);
        await w.ana.provider.removeOwnershipOffer(s.id);
        return w.ben.provider.acceptOwnership(s.id);
      },
    ],
  ]),
  ...area("detector", [
    [
      "one that does not exist",
      "null",
      (w) => none(w.ana.provider.getDevice(`no${unique()}`)),
      UNSEEN,
    ],
    [
      "no area",
      "invalid-argument",
      async (w) => {
        const s = await station(w);
        const d = deviceOf(s);
        return w.ana.provider.createDevice({ ...d, geometry: { ...d.geometry, activeAreaCm2: 0 } });
      },
    ],
    [
      "the same one created twice",
      "already-exists",
      async (w) => {
        const d = deviceOf(await station(w));
        return twice(() => w.ana.provider.createDevice(d));
      },
    ],
    [
      "a change of one that does not exist",
      "not-found",
      (w) => w.ana.provider.updateDevice(`no${unique()}`, { label: "X" }),
      UNSEEN,
    ],
    [
      "a calibration version used twice",
      "already-exists",
      async (w) => {
        const { d } = await recording(w);
        const c: v2.Calibration = {
          schemaVersion: 2,
          deviceId: d.id,
          version: 1,
          validFrom: 0,
          parameters: { gain: { value: 1, unit: "mV", origin: "manual", locked: false } },
          authorUid: w.ana.uid,
          createdAt: Date.now() - 1000,
        };
        return twice(() => w.ana.provider.addCalibration(c));
      },
    ],
    [
      "a station without an assembly",
      "null",
      async (w) => none(w.ana.provider.getAssembly((await station(w)).id)),
    ],
  ]),
  ...area("recording", [
    [
      "a stream that does not exist",
      "null",
      (w) => none(w.ana.provider.getStream(newStreamId())),
      UNSEEN,
    ],
    [
      "a session that does not exist",
      "null",
      async (w) => none(w.ana.provider.getSession((await recording(w)).streamId, "nothing")),
    ],
    [
      "a session closed twice",
      "conflict",
      async (w) => {
        const { streamId, session } = await recording(w);
        const end = {
          endedAt: lastMinute(),
          endReason: "stop" as const,
          counters: session.counters,
        };
        return twice(() => w.ana.provider.endSession(streamId, session.id, end));
      },
    ],
    [
      "a session that ends before it starts",
      "invalid-argument",
      async (w) => {
        const { streamId, session } = await recording(w);
        const end = {
          endedAt: session.startedAt - 1,
          endReason: "stop" as const,
          counters: session.counters,
        };
        return w.ana.provider.endSession(streamId, session.id, end);
      },
    ],
    [
      "the end of a session that does not exist",
      "not-found",
      async (w) => {
        const { streamId, session } = await recording(w);
        const end = {
          endedAt: lastMinute(),
          endReason: "stop" as const,
          counters: session.counters,
        };
        return w.ana.provider.endSession(streamId, "nothing", end);
      },
    ],
    [
      "counts for a closed session",
      "conflict",
      async (w) => {
        const { streamId, session } = await recording(w);
        const end = {
          endedAt: lastMinute(),
          endReason: "stop" as const,
          counters: session.counters,
        };
        await w.ana.provider.endSession(streamId, session.id, end);
        return w.ana.provider.updateSessionCounters(streamId, session.id, session.counters);
      },
    ],
    [
      "a stream stopped twice",
      "stopped",
      async (w) => {
        const { streamId } = await recording(w);
        await twice(() => w.ana.provider.setStreamStatus(streamId, "stopped"));
        return (await w.ana.provider.getStream(streamId))?.status;
      },
    ],
  ]),
  ...area("minutes", [
    [
      "none to write",
      0,
      async (w) => (await w.ana.provider.writeMinutes((await recording(w)).streamId, [])).written,
    ],
    [
      "a minute with no events is a measurement, not a gap",
      [0],
      async (w) => {
        const { streamId, session } = await recording(w);
        const ts = lastMinute();
        await w.ana.provider.writeMinutes(streamId, [minuteOf(session.id, ts, 0)]);
        return (
          await w.ana.provider.readMinutes(streamId, { fromTs: ts, toTs: ts + MIN })
        ).items.map((m) => m.n);
      },
    ],
    [
      "the same minute twice in one call",
      "invalid-argument",
      async (w) => {
        const { streamId, session } = await recording(w);
        const m = minuteOf(session.id, lastMinute());
        return w.ana.provider.writeMinutes(streamId, [m, m]);
      },
    ],
    [
      "the same minute sent again keeps the first",
      [1, 12],
      async (w) => {
        const { streamId, session } = await recording(w);
        const ts = lastMinute();
        await w.ana.provider.writeMinutes(streamId, [minuteOf(session.id, ts, 12)]);
        const r = await w.ana.provider.writeMinutes(streamId, [minuteOf(session.id, ts, 99)]);
        const page = await w.ana.provider.readMinutes(streamId, { fromTs: ts, toTs: ts + MIN });
        return [r.alreadyExisted.length, page.items[0]?.n];
      },
    ],
    [
      "a time that is not a whole minute",
      "invalid-argument",
      async (w) => {
        const { streamId, session } = await recording(w);
        return w.ana.provider.writeMinutes(streamId, [minuteOf(session.id, lastMinute() + 1)]);
      },
    ],
    [
      "a range with nothing in it",
      0,
      async (w) => {
        const { streamId } = await recording(w);
        const q = { fromTs: lastMinute() - 10 * MIN, toTs: lastMinute() };
        return (await w.ana.provider.readMinutes(streamId, q)).items.length;
      },
    ],
    [
      "a range that ends before it starts",
      "invalid-argument",
      async (w) => {
        const { streamId } = await recording(w);
        return w.ana.provider.readMinutes(streamId, {
          fromTs: lastMinute(),
          toTs: lastMinute() - MIN,
        });
      },
    ],
    [
      "a visitor on a private station",
      "permission-denied",
      async (w) => {
        const { streamId } = await recording(w);
        return w.visitor.readPublicMinutes(streamId, {
          fromTs: lastMinute() - MIN,
          toTs: lastMinute(),
        });
      },
      "rules",
    ],
    [
      "a day without a summary",
      "null",
      async (w) => none(w.ana.provider.getDaySummary((await recording(w)).streamId, "2026-01-01")),
    ],
  ]),
  ...area("live", [
    [
      "an event without a number",
      "invalid-argument",
      async (w) => {
        const { streamId } = await recording(w);
        return w.ana.provider.pushLiveEvents(streamId, [{ t: Date.now(), amplitude: Number.NaN }]);
      },
    ],
    [
      "no events",
      0,
      async (w) => (await w.ana.provider.pushLiveEvents((await recording(w)).streamId, [])).pushed,
    ],
    [
      "the status of a stream that never sent one",
      "null",
      async (w) => none(w.ana.provider.getStatus((await recording(w)).streamId)),
    ],
    [
      "nothing to prune",
      0,
      async (w) => (await w.ana.provider.pruneLive((await recording(w)).streamId)).removed,
    ],
  ]),
  ...area("space and notices", [
    [
      "complete recording chosen twice",
      "done",
      async (w) => {
        const { streamId } = await recording(w);
        return twice(() => w.ana.provider.setRecordingMode(streamId, "complete"));
      },
    ],
    [
      "the space of who never recorded",
      0,
      async (w) => (await w.ben.provider.getStorageOverview()).stations.length,
    ],
    [
      "the plan of a seismic analysis stored twice",
      "already-exists",
      async (w) => {
        const plan = await planOf(w);
        return twice(() => w.ana.provider.registerSeismicPlan(plan));
      },
    ],
    [
      "a plan, with a time nobody chose",
      true,
      async (w) => {
        const plan = await planOf(w);
        const stored = await w.ana.provider.registerSeismicPlan(plan);
        const [listed] = (await w.ana.provider.listSeismicPlans(plan.streamId)).items;
        return (
          listed?.protocol === plan.protocol &&
          listed.registeredAt === stored.registeredAt &&
          Math.abs(stored.registeredAt - Date.now()) < 60_000
        );
      },
    ],
    [
      "the plans older than the oldest one",
      0,
      async (w) => {
        const plan = await planOf(w);
        await w.ana.provider.registerSeismicPlan(plan);
        const older = { cursor: plan.id };
        return (await w.ana.provider.listSeismicPlans(plan.streamId, older)).items.length;
      },
    ],
    [
      "the plans older than one that does not exist",
      "invalid-argument",
      async (w) => {
        const { streamId } = await planOf(w);
        return w.ana.provider.listSeismicPlans(streamId, { cursor: "0".repeat(64) });
      },
    ],
    [
      "the server's clock",
      true,
      async (w) => Math.abs((await w.ana.provider.serverNow()) - Date.now()) < 60_000,
    ],
    [
      "a plan that brings its own time",
      "invalid-argument",
      async (w) => {
        const plan = { ...(await planOf(w)), registeredAt: 1 };
        return w.ana.provider.registerSeismicPlan(plan);
      },
    ],
    [
      "a plan on somebody else's stream",
      "permission-denied",
      async (w) =>
        w.ben.provider.registerSeismicPlan({ ...(await planOf(w)), authorUid: w.ben.uid }),
      "rules",
    ],
    ["own storage never set", "null", (w) => none(w.ben.provider.getOwnStorage())],
    ["own storage forgotten when there is none", "done", (w) => w.ben.provider.setOwnStorage(null)],
    ["no notifications", 0, async (w) => (await w.ben.provider.listMyNotifications()).items.length],
    [
      "a notification that does not exist, deleted",
      "done",
      (w) => w.ben.provider.deleteNotification(`no${unique()}`),
    ],
    [
      "a notification that does not exist, read",
      "not-found",
      (w) => w.ben.provider.markNotificationRead(`no${unique()}`),
    ],
    ["the admin area for who is not one", "permission-denied", (w) => w.ben.provider.listAdmins()],
  ]),
];

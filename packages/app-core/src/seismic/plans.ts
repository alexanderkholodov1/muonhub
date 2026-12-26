/**
 * The plan of a seismic analysis: stored first, then its data are read, then it is run (spec 0115).
 * What a stored plan shows depends on its dates, so each one says whether its data existed already.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import {
  EXPLORATORY_TEMPLATE_V2,
  PROTOCOL_TEMPLATES,
  assertFrozen,
  canonicalJson,
  freezePreRegistration,
  instantiateProtocol,
  runExploratoryCorrelation,
  templateHash,
  type CorrelationResult,
  type FrozenPreRegistration,
  type PreRegistration,
} from "@muonhub/seismic";
import { DAY_MS, HOUR_MS, readMinutes } from "../science/data.js";
import { readAllPages } from "./pages.js";

/** The database takes minutes up to this far ahead of its clock, so data may exist this early. */
const AHEAD_MS = 2 * 60_000;
/** The time in a plan's text and the server's may differ by the delay of storing it, no more. */
const STORING_MS = 5 * 60_000;
const MAX_SPAN_MS = 366 * DAY_MS;

/** A span to come starts at least this long after now, so the server has the plan before it begins. */
const HEAD_START_MS = 5 * 60_000;

export type SpanChoice = { readonly when: "past" | "next"; readonly days: number };

/** Whole hours: the last days up to now, or the next ones. */
export function planSpan(choice: SpanChoice, now: number): { fromTs: number; toTs: number } {
  const length = choice.days * DAY_MS;
  if (choice.when === "past") {
    const toTs = Math.floor(now / HOUR_MS) * HOUR_MS;
    return { fromTs: toTs - length, toTs };
  }
  const fromTs = Math.ceil((now + HEAD_START_MS) / HOUR_MS) * HOUR_MS;
  return { fromTs, toTs: fromTs + length };
}

export interface StoredPlan {
  readonly frozen: FrozenPreRegistration;
  /** When the server received it. */
  readonly registeredAt: number;
  /** The server had it before its span began: nobody can have seen the data. */
  readonly beforeData: boolean;
  readonly fromTs: number;
  readonly toTs: number;
}

/**
 * A plan as stored; throws when it does not match its hash or its record. Only MuonHub's own templates are
 * opened: another text could name a method that is not the one that runs.
 */
export function openPlan(stored: v2.SeismicPlan): StoredPlan {
  const frozen: FrozenPreRegistration = {
    protocol: JSON.parse(stored.protocol) as PreRegistration,
    canonical: stored.protocol,
    hash: stored.id,
  };
  assertFrozen(frozen);
  // Freezing again validates every field of what was stored.
  const { protocol } = freezePreRegistration(frozen.protocol);
  if (
    protocol.particleStreamId !== stored.streamId ||
    protocol.seismicStreamId !== stored.seismicStreamId
  )
    throw new Error("the plan is about other streams than its record");
  if (templateName(protocol) === null) throw new Error("not one of MuonHub's protocols");
  if (Math.abs(Date.parse(protocol.registeredAt) - stored.registeredAt) > STORING_MS)
    throw new Error("the plan gives another time than the server's");
  const { fromTs, toTs } = protocol.span;
  if (toTs - fromTs > MAX_SPAN_MS) throw new RangeError("the span is longer than a year");
  return {
    frozen,
    registeredAt: stored.registeredAt,
    beforeData: stored.registeredAt + AHEAD_MS <= fromTs,
    fromTs,
    toTs,
  };
}

/** The committed template a protocol comes from, or null when it is none of MuonHub's. */
export function templateName(protocol: PreRegistration): string | null {
  const { registeredAt, span, particleStreamId, seismicStreamId, ...template } = protocol;
  void [registeredAt, span, particleStreamId, seismicStreamId];
  const hash = templateHash(template);
  const found = Object.entries(PROTOCOL_TEMPLATES).find(([, t]) => templateHash(t) === hash);
  return found?.[0] ?? null;
}

/** Fixes the protocol, its span and its streams, and stores them. Reads no data. */
export async function registerPlan(
  provider: Pick<dp.DataProviderV2, "registerSeismicPlan" | "serverNow">,
  o: {
    readonly particleId: string;
    readonly seismicId: string;
    readonly choice: SpanChoice;
    readonly authorUid: string;
  },
): Promise<StoredPlan> {
  const now = await provider.serverNow();
  const frozen = freezePreRegistration(
    instantiateProtocol(EXPLORATORY_TEMPLATE_V2, {
      ...planSpan(o.choice, now),
      registeredAt: new Date(now).toISOString(),
      particleStreamId: o.particleId,
      seismicStreamId: o.seismicId,
    }),
  );
  return openPlan(
    await provider.registerSeismicPlan({
      schemaVersion: 2,
      id: frozen.hash,
      streamId: o.particleId,
      seismicStreamId: o.seismicId,
      protocol: frozen.canonical,
      authorUid: o.authorUid,
    }),
  );
}

export interface PlanList {
  /** Newest first. */
  readonly plans: readonly StoredPlan[];
  /** All the plans of the particle stream, whatever the sensor: each is one more attempt. */
  readonly ofParticle: number;
  /** Plans that cannot be read, do not match their hash or are not of MuonHub's protocols. */
  readonly damaged: number;
  /** Where the older plans of the particle stream begin; null when there are none left to read. */
  readonly older: string | null;
}

/** The stored plans of two streams: the newest, or those after `cursor`. */
export async function listPlans(
  provider: Pick<dp.DataProviderV2, "listSeismicPlans">,
  particleId: string,
  seismicId: string,
  cursor: string | null = null,
): Promise<PlanList> {
  const stored = await provider.listSeismicPlans(particleId, { cursor });
  const plans: StoredPlan[] = [];
  let damaged = stored.quarantine.count;
  for (const p of stored.items) {
    if (p.seismicStreamId !== seismicId) continue;
    try {
      plans.push(openPlan(p));
    } catch {
      damaged += 1;
    }
  }
  const ofParticle = stored.items.length + stored.quarantine.count;
  return { plans, ofParticle, damaged, older: stored.nextCursor };
}

/** A list with the older plans read after it. */
export const withOlder = (list: PlanList, next: PlanList): PlanList => ({
  plans: [...list.plans, ...next.plans],
  ofParticle: list.ofParticle + next.ofParticle,
  damaged: list.damaged + next.damaged,
  older: next.older,
});

/** Its span has ended, so its data can be read. */
export const canRun = (plan: StoredPlan, now: number): boolean => now >= plan.toTs;

export interface PlanData {
  readonly plan: StoredPlan;
  readonly particle: v2.MinuteRecord[];
  readonly seismic: v2.SampledMinuteRecord[];
  /** Clock source of every session in the data; "none" for a session that cannot be read. */
  readonly timeSources: string[];
}

/** Reads the data of a stored plan. Refuses while its span has not ended, by the server's clock. */
export async function readPlanData(
  provider: dp.DataProviderV2,
  plan: StoredPlan,
): Promise<PlanData> {
  if (!canRun(plan, await provider.serverNow()))
    throw new RangeError("the span of the plan has not ended");
  const { particleStreamId: particleId, seismicStreamId: seismicId } = plan.frozen.protocol;
  const [particle, seismic] = await Promise.all([
    readMinutes(provider, particleId, plan.fromTs, plan.toTs),
    readAllPages((q) => provider.readSampledMinutes(seismicId, q), plan.fromTs, plan.toTs),
  ]);
  const sources = (id: string, rows: readonly { sessionId: string }[]): Promise<string[]> =>
    Promise.all(
      [...new Set(rows.map((r) => r.sessionId))].map((s) =>
        provider.getSession(id, s).then(
          (x) => x?.timeProvenance.source ?? "none",
          () => "none",
        ),
      ),
    );
  const timeSources = (
    await Promise.all([sources(particleId, particle), sources(seismicId, seismic)])
  ).flat();
  return { plan, particle, seismic, timeSources };
}

export interface PlanRun {
  readonly result: CorrelationResult;
  readonly ranAt: number;
  /** Minutes read of each stream. */
  readonly minutes: { readonly particle: number; readonly seismic: number };
  /** SHA-256 of those minutes: two runs with another one were not run on the same data. */
  readonly dataHash: string;
}

/** Runs exactly what was stored, and says on which data. */
export async function runPlan(data: PlanData, ranAt: number): Promise<PlanRun> {
  const { particle, seismic, plan } = data;
  const { protocol } = plan.frozen;
  const result = runExploratoryCorrelation(plan.frozen, {
    particleStreamId: protocol.particleStreamId,
    seismicStreamId: protocol.seismicStreamId,
    prospective: plan.beforeData,
    timeSources: data.timeSources,
    particle,
    seismic,
  });
  const text = new TextEncoder().encode(canonicalJson({ particle, seismic }));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", text));
  return {
    result,
    ranAt,
    minutes: { particle: particle.length, seismic: seismic.length },
    dataHash: [...hash].map((b) => b.toString(16).padStart(2, "0")).join(""),
  };
}

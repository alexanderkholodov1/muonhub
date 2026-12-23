/**
 * The plan of a seismic analysis: stored first, then its data are read, then it is run (spec 0115).
 * What a stored plan shows depends on its dates, so each one says whether its data existed already.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import {
  EXPLORATORY_TEMPLATE_V2,
  assertFrozen,
  freezePreRegistration,
  instantiateProtocol,
  runExploratoryCorrelation,
  type CorrelationResult,
  type FrozenPreRegistration,
  type PreRegistration,
  type ProtocolTemplate,
} from "@muonhub/seismic";
import { DAY_MS, HOUR_MS, readMinutes } from "../science/data.js";
import { readAllPages } from "./pages.js";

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

/** A plan as stored, checked against its hash and its record; throws when they do not agree. */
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
  const { fromTs, toTs } = protocol.span;
  return {
    frozen,
    registeredAt: stored.registeredAt,
    beforeData: stored.registeredAt <= fromTs,
    fromTs,
    toTs,
  };
}

/** The part of a protocol that is its template, to compare its hash with the committed ones. */
export function templateOf(protocol: PreRegistration): ProtocolTemplate {
  const { registeredAt, span, particleStreamId, seismicStreamId, ...template } = protocol;
  void [registeredAt, span, particleStreamId, seismicStreamId];
  return template;
}

/** Fixes the protocol, its span and its streams, and stores them. Reads no data. */
export async function registerPlan(
  provider: Pick<dp.DataProviderV2, "registerSeismicPlan">,
  o: {
    readonly particleId: string;
    readonly seismicId: string;
    readonly choice: SpanChoice;
    readonly authorUid: string;
    readonly now: number;
  },
): Promise<StoredPlan> {
  const frozen = freezePreRegistration(
    instantiateProtocol(EXPLORATORY_TEMPLATE_V2, {
      ...planSpan(o.choice, o.now),
      registeredAt: new Date(o.now).toISOString(),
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
  /** Plans that cannot be read or do not match their hash. */
  readonly damaged: number;
  /** There are older plans of the particle stream that were not read. */
  readonly more: boolean;
}

/** The stored plans of two streams. */
export async function listPlans(
  provider: Pick<dp.DataProviderV2, "listSeismicPlans">,
  particleId: string,
  seismicId: string,
): Promise<PlanList> {
  const stored = await provider.listSeismicPlans(particleId);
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
  return { plans, damaged, more: stored.truncated === true };
}

/** Its span has ended, so its data can be read. */
export const canRun = (plan: StoredPlan, now: number): boolean => now >= plan.toTs;

export interface PlanData {
  readonly plan: StoredPlan;
  readonly particle: v2.MinuteRecord[];
  readonly seismic: v2.SampledMinuteRecord[];
  /** Clock source of every session in the data; "none" for a session that cannot be read. */
  readonly timeSources: string[];
}

/** Reads the data of a stored plan. Refuses while its span has not ended: no early look. */
export async function readPlanData(
  provider: dp.DataProviderV2,
  plan: StoredPlan,
  now: number,
): Promise<PlanData> {
  if (!canRun(plan, now)) throw new RangeError("the span of the plan has not ended");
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

/** Runs exactly what was stored. */
export function runPlan(data: PlanData): CorrelationResult {
  const { protocol } = data.plan.frozen;
  return runExploratoryCorrelation(data.plan.frozen, {
    particleStreamId: protocol.particleStreamId,
    seismicStreamId: protocol.seismicStreamId,
    timeSources: data.timeSources,
    particle: data.particle,
    seismic: data.seismic,
  });
}

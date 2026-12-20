/**
 * Admission control (spec 0099 FR4). Spark has no server compute, so nothing enforces a quota
 * before Firebase does; this pure function lets the agent and the web decline or warn before a
 * write that would push a resource past its thresholds. The caller decides what to do.
 */
import {
  DEFAULT_THRESHOLDS,
  limitOf,
  statusOf,
  type ResourceId,
  type Thresholds,
} from "./limits.js";

export interface AdmitRequest {
  readonly resource: ResourceId;
  /** How much the operation adds, in the resource's unit. */
  readonly amount: number;
}

export type Decision = "allow" | "warn" | "deny";

export interface AdmitResult {
  readonly decision: Decision;
  /** Fraction of the limit after the operation; null without a reading. */
  readonly fractionAfter: number | null;
  readonly reason: string;
}

/**
 * `current` is the resource's latest reading (in its unit), or undefined when there is none: then
 * the operation is allowed and the reason says nothing was measured.
 */
export function admit(
  request: AdmitRequest,
  current: number | undefined,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): AdmitResult {
  if (!(request.amount >= 0)) throw new RangeError("amount must be non-negative");
  const { limit } = limitOf(request.resource);
  if (current === undefined) {
    return {
      decision: "allow",
      fractionAfter: null,
      reason: `no reading of ${request.resource}; usage unknown`,
    };
  }
  const fractionAfter = (current + request.amount) / limit;
  const pct = (fractionAfter * 100).toFixed(1);
  switch (statusOf(fractionAfter, thresholds)) {
    case "critical":
      return {
        decision: "deny",
        fractionAfter,
        reason: `${request.resource} would reach ${pct} % of its limit (critical at ${thresholds.critical * 100} %)`,
      };
    case "warning":
      return {
        decision: "warn",
        fractionAfter,
        reason: `${request.resource} would reach ${pct} % of its limit (warning at ${thresholds.warning * 100} %)`,
      };
    default:
      return { decision: "allow", fractionAfter, reason: `${request.resource} at ${pct} %` };
  }
}

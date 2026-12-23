/**
 * Multichannel hit lines (spec 0096 FR14–FR15). Driven by the device type: the fields mapped to
 * `deviceTime`, `channel` and `amplitude`. A line that does not parse is `malformed`: it stays in
 * the raw layer (the agent keeps every line) and is counted, never turned into a hit.
 */
import type { v2 } from "@muonhub/shared";

export interface RawHit {
  /** Device clock reading as printed (before rollover unwrapping), in microseconds. */
  readonly tickUs: number;
  readonly channel: number;
  readonly amplitude: number;
}

export type HitParse =
  { kind: "hit"; hit: RawHit } | { kind: "header" } | { kind: "malformed"; reason: string };

const SEP: Record<string, RegExp> = { whitespace: /[\t ]+/, tab: /\t/, comma: /,/, semicolon: /;/ };
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const TO_US: Partial<Record<v2.FieldMapping["unit"], number>> = { us: 1, ms: 1000, s: 1_000_000 };

/** Microseconds of one unit of the device's time column. */
export function tickUs(deviceType: v2.DeviceType): number {
  const p = deviceType.parser;
  const unit =
    p.kind === "columns" ? p.fields.find((f) => f.quantity === "deviceTime")?.unit : undefined;
  return (unit === undefined ? undefined : TO_US[unit]) ?? 1;
}

export function createHitParser(deviceType: v2.DeviceType): (text: string) => HitParse {
  const p = deviceType.parser;
  if (p.kind !== "columns") throw new Error("multichannel hits need a columns parser");
  const find = (q: v2.CanonicalQuantity): v2.FieldMapping | undefined =>
    p.fields.find((f) => f.quantity === q);
  const time = find("deviceTime");
  const channel = find("channel");
  const amp = find("amplitude") ?? find("adc");
  if (
    time === undefined ||
    channel === undefined ||
    typeof time.source !== "number" ||
    typeof channel.source !== "number"
  )
    throw new Error("a multichannel device type maps deviceTime and channel to columns");
  const k = TO_US[time.unit];
  if (k === undefined) throw new Error(`unsupported device time unit ${time.unit}`);
  const header = p.headerPattern === undefined ? null : new RegExp(p.headerPattern);
  const sep = SEP[p.separator ?? "whitespace"] ?? SEP["whitespace"]!;
  const ts = time.source;
  const cs = channel.source;
  const as = typeof amp?.source === "number" ? amp.source : null;
  return (text) => {
    const t = text.trim();
    if (t.length === 0) return { kind: "malformed", reason: "empty" };
    if (header?.test(t) === true) return { kind: "header" };
    const cols = t.split(sep);
    const tok = (i: number): number | undefined => {
      const s = cols[i];
      return s !== undefined && NUMBER.test(s) ? Number(s) : undefined;
    };
    const tick = tok(ts);
    const ch = tok(cs);
    if (tick === undefined || tick < 0) return { kind: "malformed", reason: "device time" };
    if (ch === undefined || !Number.isInteger(ch) || ch < 0 || ch >= deviceType.channels)
      return { kind: "malformed", reason: "channel" };
    const a = as === null ? 0 : tok(as);
    if (a === undefined) return { kind: "malformed", reason: "amplitude" };
    return { kind: "hit", hit: { tickUs: tick * k, channel: ch, amplitude: a } };
  };
}

/**
 * Unwraps a free-running device clock of `bits` bits (counted in ticks of `tickUs`) and maps it to
 * epoch ms through an anchor on host time, re-anchored when the two drift apart by more than
 * `resyncMs` (counted as a clock anomaly). A small backward step is hits printed out of order: also
 * an anomaly, and the hit keeps its own time, even across a rollover.
 */
export class DeviceClock {
  private wraps = 0;
  /** Tick of the newest hit so far. */
  private newest: number | null = null;
  private anchor: { deviceUs: number; epochMs: number } | null = null;
  anomalies = 0;
  private readonly modulus: number;

  constructor(
    bits: number | undefined,
    private readonly resyncMs = 2000,
    tick = 1,
  ) {
    this.modulus = bits === undefined ? Number.POSITIVE_INFINITY : 2 ** bits * tick;
  }

  /** Continuous device time (µs) and its epoch time (ms) for a hit received at `hostMs`. */
  map(tickUs: number, hostMs: number): { deviceUs: number; epochMs: number } {
    let wraps = this.wraps;
    const step = this.newest === null ? 0 : tickUs - this.newest;
    if (step < -this.modulus / 2) wraps += 1;
    else if (step > this.modulus / 2 && wraps > 0) wraps -= 1; // from before the rollover
    const late = wraps < this.wraps || (wraps === this.wraps && step < 0);
    if (late) this.anomalies++;
    const deviceUs = wraps === 0 ? tickUs : tickUs + wraps * this.modulus;
    this.anchor ??= { deviceUs, epochMs: hostMs };
    let epochMs = this.anchor.epochMs + (deviceUs - this.anchor.deviceUs) / 1000;
    const jumped = Math.abs(epochMs - hostMs) > this.resyncMs;
    if (jumped) {
      this.anomalies++;
      this.anchor = { deviceUs, epochMs: hostMs };
      epochMs = hostMs;
    }
    if (!late || jumped) {
      this.wraps = wraps;
      this.newest = tickUs;
    }
    return { deviceUs, epochMs };
  }

  /** Forget the mapping (new session). */
  reset(): void {
    this.wraps = 0;
    this.newest = null;
    this.anchor = null;
  }
}

/**
 * Clock provenance (spec 0087 FR7b, FR14): read-only `timedatectl show` and `chronyc tracking`
 * queries through `execFile` (never a shell), and the boot hold: minute output is held after boot
 * until the OS reports `NTPSynchronized=yes`; after 10 minutes without it, minutes are produced with
 * `timeProvenance.source: "none"` — never silently labelled `ntp`.
 */
import { execFile } from "node:child_process";
import { parseW32tmStatus } from "../platform/clock.js";
import type { v2 } from "@muonhub/shared";

export interface ClockReading {
  synchronized: boolean;
  /** Offset of the system clock from its reference, ms (0 when unknown). */
  offsetMs: number;
  driftPpm?: number;
  /** chrony's reference (an NTP server, or a local reference clock such as "PPS" or "GPS"). */
  reference?: string;
  /** False when no tool could be queried at all. */
  known: boolean;
}

/** chrony reference names of a GPS receiver or its pulse-per-second line (spec 0100 FR7). */
const GPS_REFERENCES = new Set(["PPS", "GPS", "NMEA", "GPSD", "SHM0", "SHM1"]);

export interface ClockProbe {
  read(): Promise<ClockReading>;
}

function run(cmd: string, args: string[], timeoutMs = 5000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 64 * 1024 }, (error, stdout) => {
      resolve(error ? null : stdout);
    });
  });
}

/**
 * Parses `chronyc -c tracking` (CSV): field 1 = reference name, field 4 = system time offset (s),
 * field 7 = frequency (ppm). chrony's offset is the correction still to add to the system clock
 * (positive: the clock is slow; client.c prints "slow of NTP time"), the opposite of `offsetMs`.
 */
export function parseChronyTracking(
  csv: string,
): { offsetMs: number; driftPpm: number; reference: string } | null {
  const f = csv.trim().split(",");
  const off = Number(f[4]);
  const ppm = Number(f[7]);
  if (f.length < 8 || !Number.isFinite(off)) return null;
  return {
    offsetMs: off === 0 ? 0 : -off * 1000,
    driftPpm: Number.isFinite(ppm) ? ppm : 0,
    reference: (f[1] ?? "").trim(),
  };
}

export function createSystemClockProbe(platform: string = process.platform): ClockProbe {
  if (platform === "win32") {
    return {
      async read() {
        const out = await run("w32tm", ["/query", "/status"]);
        const parsed = out === null ? null : parseW32tmStatus(out);
        return { known: parsed !== null, synchronized: parsed?.synchronized ?? false, offsetMs: 0 };
      },
    };
  }
  if (platform === "darwin") {
    // No read-only probe of macOS's time service: minutes say `none` unless an RTC is declared.
    return { read: () => Promise.resolve({ known: false, synchronized: false, offsetMs: 0 }) };
  }
  return {
    async read() {
      const td = await run("timedatectl", ["show", "-p", "NTPSynchronized", "--value"]);
      const chrony = await run("chronyc", ["-c", "tracking"]);
      const parsed = chrony === null ? null : parseChronyTracking(chrony);
      return {
        known: td !== null || parsed !== null,
        synchronized: td?.trim() === "yes",
        offsetMs: parsed?.offsetMs ?? 0,
        ...(parsed === null ? {} : { driftPpm: parsed.driftPpm, reference: parsed.reference }),
      };
    },
  };
}

export const BOOT_HOLD_MS = 10 * 60_000;
export const CLOCK_POLL_MS = 10 * 60_000;

export class ClockGate {
  private reading: ClockReading = { synchronized: false, offsetMs: 0, known: false };
  private measuredAt: number;
  private holdingNow: boolean;
  private readonly releasedListeners: ((how: "synced" | "timeout") => void)[] = [];
  private readonly started: number;

  constructor(
    private readonly now: () => number,
    options: { hold: boolean; holdMs?: number; rtc?: boolean } = { hold: true },
  ) {
    this.rtc = options.rtc ?? false;
    this.started = now();
    this.measuredAt = this.started;
    this.holdingNow = options.hold;
    this.holdMs = options.holdMs ?? BOOT_HOLD_MS;
  }

  private readonly holdMs: number;
  /** The operator declared a battery-backed real-time clock (an offline station). */
  private readonly rtc: boolean;

  /** True while minutes must be held back (boot, clock not yet synchronized). */
  get holding(): boolean {
    return this.holdingNow;
  }

  get synchronized(): boolean {
    return this.reading.synchronized;
  }

  onRelease(fn: (how: "synced" | "timeout") => void): void {
    this.releasedListeners.push(fn);
  }

  /** Feeds a probe result; releases the hold when synchronized or after the timeout. */
  update(reading: ClockReading): void {
    this.reading = reading;
    this.measuredAt = this.now();
    this.evaluate();
  }

  /** Called periodically: releases the hold on timeout even without a probe result. */
  evaluate(): void {
    if (!this.holdingNow) return;
    if (this.reading.synchronized) this.release("synced");
    else if (this.now() - this.started >= this.holdMs) this.release("timeout");
  }

  private release(how: "synced" | "timeout"): void {
    this.holdingNow = false;
    for (const fn of this.releasedListeners) fn(how);
  }

  /**
   * Synchronized to a GPS or PPS reference → `gps`; to anything else → `ntp`; not synchronized on a
   * machine with a declared RTC → `rtc` (time kept by the RTC since its last setting, offset
   * unknown); otherwise `none`. Offset and drift are reported only for a synchronized clock.
   */
  provenance(): v2.TimeProvenance {
    const r = this.reading;
    const source: v2.TimeProvenance["source"] = r.synchronized
      ? GPS_REFERENCES.has((r.reference ?? "").toUpperCase())
        ? "gps"
        : "ntp"
      : this.rtc
        ? "rtc"
        : "none";
    const synced = source === "ntp" || source === "gps";
    return {
      source,
      offsetMs: synced ? r.offsetMs : 0,
      ...(synced && r.driftPpm !== undefined ? { driftPpm: this.reading.driftPpm } : {}),
      measuredAt: this.measuredAt,
    };
  }
}

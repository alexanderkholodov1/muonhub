/**
 * Historical import (spec 0103 FR1): the time of each line of a detector file. Pure: no I/O.
 *
 * A time is never invented (v5 rescaled files to 24 h and anchored them at "today" or at the
 * file name's date): it comes from the line itself (agent mirror, v5 bridge) or from the device
 * clock relative to an anchor the file or the user gives (detector log). Without one the import is
 * refused; after a device-clock reset the remaining lines of a detector log cannot be timed and are
 * counted, never guessed.
 */
import type { v2 } from "@muonhub/shared";

export type ImportFormat = v2.ImportOrigin["format"];
export type ImportAnchor = v2.ImportOrigin["anchor"];
export const IMPORT_FORMATS: readonly ImportFormat[] = [
  "agent-mirror",
  "v5-bridge",
  "detector-log",
  "v5-export",
];

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}

/** `<ISO-8601 UTC>\t<line>`, as `mirror/mirror.ts` writes it. */
const MIRROR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)\t(.*)$/;
/** `YYYY-MM-DD HH:MM:SS.mmm\t<line>` in the lab PC's local time (v5 `serial_bridge.py`). */
const BRIDGE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})\t(.*)$/;
/** The header v5's session manager anchored on (session-manager.js). */
const LOG_STARTED = /^---\s*Log\s+started.*\bat\s+(\S+)\s*---$/i;
const LOG_STOPPED = /^---\s*Log\s+stopped.*---$/i;
const ZONED = /(Z|[+-]\d{2}:?\d{2})$/;
const LOCAL_ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/;

/** `±HH:MM` (or `Z`) → minutes east of UTC. */
export function parseUtcOffset(text: string): number {
  if (text === "Z") return 0;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(text);
  if (m === null)
    throw new ImportError(`--utc-offset must look like -05:00 or +01:00 (got ${text})`);
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  if (minutes > 14 * 60) throw new ImportError(`--utc-offset out of range: ${text}`);
  return m[1] === "-" ? -minutes : minutes;
}

/** An instant written with its zone (`2024-03-01T08:00:00-05:00`); a zone-less time is refused. */
export function parseZonedInstant(text: string, what: string): number {
  if (!ZONED.test(text)) {
    throw new ImportError(`${what} must carry its zone, e.g. 2024-03-01T08:00:00-05:00`);
  }
  const ms = Date.parse(text);
  const day = /^(\d{4})-(\d{2})-(\d{2})T/.exec(text);
  if (
    day !== null &&
    Number.isNaN(
      checked(
        [day[1], day[2], day[3], "0", "0", "0"],
        Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])),
      ),
    )
  )
    throw new ImportError(`${what} is not a date that exists: ${text}`);
  if (!Number.isFinite(ms)) throw new ImportError(`${what} is not a valid time: ${text}`);
  return ms;
}

function localTime(parts: readonly (string | undefined)[], offsetMin: number): number {
  const [y, mo, d, h, mi, s, ms] = parts.map((p) => Number(p ?? 0));
  return checked(parts, Date.UTC(y!, mo! - 1, d!, h!, mi!, s!, ms!)) - offsetMin * 60_000;
}

/** A date that does not exist (30 February, 25:00) is refused: JavaScript would move it. */
function checked(parts: readonly (string | undefined)[], ms: number): number {
  const at = new Date(ms);
  const read = Number.isFinite(ms)
    ? [
        at.getUTCFullYear(),
        at.getUTCMonth() + 1,
        at.getUTCDate(),
        at.getUTCHours(),
        at.getUTCMinutes(),
        at.getUTCSeconds(),
      ]
    : [];
  return read.length === 6 && read.every((v, i) => v === Number(parts[i])) ? ms : Number.NaN;
}

/** A time from a header: zoned, or local with the offset the user gave. */
function headerTime(text: string, offsetMin: number | undefined): number {
  if (ZONED.test(text)) return parseZonedInstant(text, "the log header's time");
  const m = LOCAL_ISO.exec(text);
  if (m === null) throw new ImportError(`the log header's time is not readable: ${text}`);
  if (offsetMin === undefined) {
    throw new ImportError(
      "the log header's time has no zone: give the lab's --utc-offset (e.g. -05:00)",
    );
  }
  const at = localTime(
    [m[1], m[2], m[3], m[4], m[5], m[6], (m[7] ?? "0").padEnd(3, "0")],
    offsetMin,
  );
  if (Number.isNaN(at))
    throw new ImportError(`the log header's time is not a date that exists: ${text}`);
  return at;
}

/** The format of a file from its first non-blank lines. */
export function detectFormat(firstLines: readonly string[]): ImportFormat {
  for (const raw of firstLines) {
    const line = raw.trim();
    if (line === "") continue;
    if (MIRROR.test(raw)) return "agent-mirror";
    if (BRIDGE.test(raw) || line.startsWith("# MuNRa Detector Data")) return "v5-bridge";
    if (LOG_STARTED.test(line)) return "detector-log";
  }
  return "detector-log";
}

export interface TimerOptions {
  format: ImportFormat;
  /** Minutes east of UTC of the lab's clock (v5 bridge files and zone-less headers). */
  utcOffsetMin?: number;
  /** The given anchor of a detector log (epoch ms of its first line). */
  start?: number;
  /** The device clock of a parsed line, in ms (detector logs only). */
  deviceTimeMs: (text: string) => number | undefined;
  /** Rollover period of the device clock in ms, if it wraps (Arduino `millis()`). */
  rolloverMs?: number | null;
}

export type TimedLine =
  | { kind: "line"; hostTs: number; text: string }
  /** Comments, headers and blank lines of the file format (not detector output). */
  | { kind: "skip" }
  /** A detector line whose time cannot be known (after a device-clock reset). */
  | { kind: "untimed" };

/** Gives each line of a file its time, in file order. */
export class LineTimer {
  private anchor: number | null;
  private firstDevice: number | null = null;
  private prevDevice: number | null = null;
  private wrapOffset = 0;
  private lastTs: number | null = null;
  private stopped = false;
  private anchorKind: ImportAnchor;

  constructor(private readonly o: TimerOptions) {
    if (o.format === "v5-bridge" && o.utcOffsetMin === undefined) {
      throw new ImportError(
        "a v5 bridge file holds the lab PC's local time without a zone: give --utc-offset (e.g. -05:00)",
      );
    }
    this.anchor = o.format === "detector-log" && o.start !== undefined ? o.start : null;
    this.anchorKind = o.format === "detector-log" ? "given" : "line";
  }

  /** How the times were obtained (for the sessions' import origin). */
  get anchorUsed(): ImportAnchor {
    return this.anchorKind;
  }

  next(raw: string): TimedLine {
    const text = raw.replace(/\r$/, "");
    switch (this.o.format) {
      case "agent-mirror": {
        const m = MIRROR.exec(text);
        if (m === null) return text.trim() === "" ? { kind: "skip" } : { kind: "untimed" };
        const parts = m[1]!.slice(0, 19).split(/[-T:]/);
        return this.timed(checked(parts, Date.parse(m[1]!)), m[2]!);
      }
      case "v5-bridge": {
        if (text.startsWith("#") || text.trim() === "") return { kind: "skip" };
        const m = BRIDGE.exec(text);
        if (m === null) return { kind: "untimed" };
        const ts = localTime([m[1], m[2], m[3], m[4], m[5], m[6], m[7]], this.o.utcOffsetMin ?? 0);
        return this.timed(ts, m[8]!);
      }
      case "detector-log":
        return this.deviceTimed(text);
      case "v5-export":
        throw new ImportError("a v5 export holds minutes, not lines: give --v5-profile");
    }
  }

  private timed(hostTs: number, text: string): TimedLine {
    if (Number.isNaN(hostTs)) return { kind: "untimed" };
    this.lastTs = hostTs;
    return { kind: "line", hostTs, text };
  }

  private deviceTimed(text: string): TimedLine {
    const line = text.trim();
    if (line === "" || LOG_STOPPED.test(line)) return { kind: "skip" };
    const header = LOG_STARTED.exec(line);
    if (header !== null) {
      // A given --start wins over the header; a second header starts nothing new.
      if (this.anchor === null) {
        this.anchor = headerTime(header[1]!, this.o.utcOffsetMin);
        this.anchorKind = "header";
      }
      return { kind: "skip" };
    }
    if (this.stopped) return { kind: "untimed" };
    const device = this.o.deviceTimeMs(text);
    if (device === undefined) {
      // Not a data line (a device banner, a malformed line): it keeps the last time, so the
      // pipeline counts it where it appeared; before any data it has no time.
      return this.lastTs === null ? { kind: "skip" } : this.timed(this.lastTs, text);
    }
    if (this.anchor === null) {
      throw new ImportError(
        "this detector log has no '--- Log started … at <time> ---' header: give --start with the time of its first line",
      );
    }
    let t = device + this.wrapOffset;
    const period = this.o.rolloverMs ?? null;
    if (this.prevDevice !== null && t < this.prevDevice) {
      const raw = this.prevDevice - this.wrapOffset;
      if (period !== null && raw > 0.75 * period && device < 0.25 * period) {
        this.wrapOffset += period;
        t = device + this.wrapOffset;
      } else {
        // The device restarted: its clock no longer relates to the anchor.
        this.stopped = true;
        return { kind: "untimed" };
      }
    }
    this.firstDevice ??= t;
    this.prevDevice = t;
    return this.timed(this.anchor + (t - this.firstDevice), text);
  }
}

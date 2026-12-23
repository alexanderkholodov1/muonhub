/** The coincidence analysis of some channels of events (spec 0095 FR16). */
import {
  delayHistogram,
  makeCard,
  scanWindows,
  type DelayHistogram,
  type EventChannel,
  type HitPattern,
  type ParameterCard,
  type WindowScan,
} from "@muonhub/physics";

export type Role = "require" | "anyOf" | "veto" | "ignore";
export type Source = "live" | "file" | "demo";

export interface Channel {
  id: string;
  label: string;
  times: number[];
  offsetMs: number;
  role: Role;
}

export interface CoincidenceResult {
  readonly scan: WindowScan;
  readonly delays: DelayHistogram[];
  readonly pattern: HitPattern;
  readonly windows: number[];
}

export interface CoincidenceOptions {
  readonly windows: number[];
  readonly resolutionMs: number;
  readonly anyMin: number;
  readonly maxLagMs: number;
}

/** The positive numbers of a list typed by a person. */
export function parseWindows(text: string): number[] {
  return text
    .split(/[,; ]+/)
    .map(Number)
    .filter((v) => Number.isFinite(v) && v > 0);
}

/** The channels with one more event of `id`, in time order; an event already there changes nothing. */
export const addEvent = (channels: readonly Channel[], id: string, ts: number): Channel[] =>
  channels.map((c) =>
    c.id === id && !c.times.includes(ts)
      ? { ...c, times: [...c.times, ts].sort((a, b) => a - b) }
      : c,
  );

export function analyzeCoincidences(
  channels: readonly Channel[],
  o: CoincidenceOptions,
): CoincidenceResult {
  const ids = (role: Role): string[] => channels.filter((c) => c.role === role).map((c) => c.id);
  const require = ids("require");
  const any = ids("anyOf");
  const veto = ids("veto");
  const pattern: HitPattern = {
    require,
    ...(any.length > 0 ? { anyOf: { channels: any, min: Math.min(o.anyMin, any.length) } } : {}),
    ...(veto.length > 0 ? { veto } : {}),
  };
  const events: EventChannel[] = channels.map(({ id, times, offsetMs }) => ({
    id,
    times,
    offsetMs,
  }));
  const scan = scanWindows(events, pattern, o.windows, { resolutionMs: o.resolutionMs });
  const ref = events.find((c) => c.id === require[0]);
  const ignored = new Set(ids("ignore"));
  const delays =
    ref === undefined
      ? []
      : events
          .filter((c) => c.id !== ref.id && !ignored.has(c.id))
          .map((c) =>
            delayHistogram(ref, c, o.maxLagMs, Math.max(o.resolutionMs, o.maxLagMs / 100)),
          );
  return { scan, delays, pattern, windows: o.windows };
}

const VIEW_OF = { live: "live-window", file: "local-file", demo: "synthetic-demo" } as const;

/** What the result was computed from and how, to be kept beside it. */
export function coincidenceCard(o: {
  readonly channels: readonly Channel[];
  readonly source: Source;
  readonly result: CoincidenceResult;
  readonly resolutionMs: number;
  readonly maxLagMs: number;
  readonly now: number;
  readonly build?: string;
}): ParameterCard {
  const { channels, result } = o;
  return makeCard({
    kind: "coincidences",
    inputs: channels.map((c) => ({
      streamId: c.id,
      viewId: VIEW_OF[o.source],
      label: c.label,
      fromTs: c.times[0] ?? 0,
      toTs: c.times[c.times.length - 1] ?? 0,
    })),
    parameters: {
      source: o.source,
      pattern: result.pattern,
      halfWindowsMs: result.windows,
      resolutionMs: o.resolutionMs,
      offsetsMs: Object.fromEntries(channels.map((c) => [c.id, c.offsetMs])),
      maxLagMs: o.maxLagMs,
    },
    provenances: [result.scan.provenance, ...result.delays.map((d) => d.provenance)],
    createdAt: o.now,
    ...(o.build === undefined ? {} : { build: o.build }),
  });
}

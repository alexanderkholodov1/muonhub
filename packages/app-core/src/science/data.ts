/**
 * Data loading for the science pages (spec 0095 FR15–FR19): the streams a user can read, their
 * minutes and hourly summaries over a range, their stored views and the device's calibrations.
 * Everything goes through the data provider; nothing is written here except on explicit request.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import type { RecipeCalibration, RecipeHour, RecipeInput } from "@muonhub/physics";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export interface StreamOption {
  readonly streamId: string;
  readonly label: string;
  readonly stationId: string;
  readonly stationName: string;
  readonly device: v2.Device | null;
}

/** Every stream of every station the signed-in user owns or belongs to. */
export async function listReadableStreams(provider: dp.DataProviderV2): Promise<StreamOption[]> {
  const [mine, shared] = await Promise.all([
    provider.listMyStations(),
    provider.listSharedWithMe(),
  ]);
  const stations = [...mine.items, ...shared.items.map((s) => s.station)];
  const out: StreamOption[] = [];
  for (const station of stations) {
    const [streams, devices] = await Promise.all([
      provider.listStreams(station.id),
      provider.listDevices(station.id),
    ]);
    for (const s of streams.items) {
      const device = devices.items.find((d) => d.id === s.deviceId) ?? null;
      out.push({
        streamId: s.id,
        label: `${station.name} — ${device?.label ?? s.id}`,
        stationId: station.id,
        stationName: station.name,
        device,
      });
    }
  }
  return out;
}

export async function readMinutes(
  provider: dp.DataProviderV2,
  streamId: string,
  fromTs: number,
  toTs: number,
): Promise<v2.MinuteRecord[]> {
  const out: v2.MinuteRecord[] = [];
  let cursor: string | null = null;
  do {
    const page: dp.Page<v2.MinuteRecord> = await provider.readMinutes(streamId, {
      fromTs,
      toTs,
      limit: 2000,
      cursor,
    });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return out;
}

const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Hour entries of the day summaries covering [fromTs, toTs), oldest first; gaps stay absent. */
export async function readHourEntries(
  provider: dp.DataProviderV2,
  streamId: string,
  fromTs: number,
  toTs: number,
): Promise<v2.HourEntry[]> {
  const out: v2.HourEntry[] = [];
  let cursor: string | null = null;
  do {
    const page: dp.Page<v2.DaySummary> = await provider.listDaySummaries(
      streamId,
      dayKey(fromTs),
      dayKey(toTs - 1),
      { limit: 100, cursor },
    );
    for (const d of page.items) {
      for (const h of Object.values(d.hours)) {
        if (h.hourStart >= fromTs && h.hourStart < toTs) out.push(h);
      }
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  return out.sort((a, b) => a.hourStart - b.hourStart);
}

export function toRecipeHour(h: v2.HourEntry): RecipeHour {
  return {
    hourStart: h.hourStart,
    completeMinutes: h.completeMinutes,
    n: h.n,
    ...(h.liveMs === undefined ? {} : { liveMs: h.liveMs }),
    ...(h.pressureHpa === undefined ? {} : { pressureHpa: h.pressureHpa }),
    ...(h.histogram === undefined ? {} : { histogram: h.histogram }),
    ...(h.saturated === undefined ? {} : { saturated: h.saturated }),
  };
}

export async function readHours(
  provider: dp.DataProviderV2,
  streamId: string,
  fromTs: number,
  toTs: number,
): Promise<RecipeHour[]> {
  return (await readHourEntries(provider, streamId, fromTs, toTs)).map(toRecipeHour);
}

export function toRecipeCalibrations(cals: readonly v2.Calibration[]): RecipeCalibration[] {
  return cals.map((c) => ({
    version: c.version,
    validFrom: c.validFrom,
    parameters: c.parameters,
  }));
}

/** Fixed histogram edges of the device's type and their unit, when it declares them. */
export async function histogramBinning(
  provider: dp.DataProviderV2,
  device: v2.Device | null,
): Promise<{ edges: readonly number[]; unit: "mV" | "adc" } | undefined> {
  if (device === null) return undefined;
  const type = await provider.getDeviceType(device.deviceType.id, device.deviceType.version);
  const edges = type?.defaults.histogramEdges;
  if (type === null || edges === undefined) return undefined;
  const saturation = type.defaults.saturation ?? device.saturation;
  return { edges, unit: saturation?.unit === "adc" ? "adc" : "mV" };
}

export interface ViewOption {
  /** "raw" or a stored view id. */
  readonly id: string;
  readonly version?: number;
  readonly name: string;
  readonly steps: readonly v2.RecipeStep[];
}

export const RAW_VIEW: ViewOption = { id: v2.RAW_VIEW_ID, name: "Raw", steps: [] };

/** The raw view first, then the latest version of each stored view. */
export function viewOptions(views: readonly v2.View[]): ViewOption[] {
  const latest = new Map<string, v2.View>();
  for (const v of views) {
    const prev = latest.get(v.id);
    if (prev === undefined || v.version > prev.version) latest.set(v.id, v);
  }
  return [
    RAW_VIEW,
    ...[...latest.values()].map((v) => ({
      id: v.id,
      version: v.version,
      name: `${v.name} (v${v.version})`,
      steps: v.steps,
    })),
  ];
}

/** Everything a recipe needs for one stream over a range. */
export async function loadRecipeInput(
  provider: dp.DataProviderV2,
  stream: StreamOption,
  fromTs: number,
  toTs: number,
  needHours: boolean,
): Promise<RecipeInput> {
  const [minutes, hours, cals, binning] = await Promise.all([
    readMinutes(provider, stream.streamId, fromTs, toTs),
    needHours ? readHours(provider, stream.streamId, fromTs, toTs) : Promise.resolve(undefined),
    stream.device === null
      ? Promise.resolve([])
      : provider.listCalibrations(stream.device.id).then((r) => r.items),
    needHours ? histogramBinning(provider, stream.device) : Promise.resolve(undefined),
  ]);
  return {
    fromTs,
    toTs,
    minutes,
    ...(hours === undefined ? {} : { hours }),
    ...(binning === undefined
      ? {}
      : { histogramEdges: binning.edges, histogramUnit: binning.unit }),
    calibrations: toRecipeCalibrations(cals),
  };
}

/** Bin width (ms) a view produces: its `bin` step, else one minute. */
export function viewBinMs(steps: readonly v2.RecipeStep[]): number {
  const bin = steps.find((s): s is Extract<v2.RecipeStep, { kind: "bin" }> => s.kind === "bin");
  return (bin?.minutes ?? 1) * MINUTE_MS;
}

/** The last `ms` up to the hour that has just ended. */
export function lastHours(ms: number, now: number): { fromTs: number; toTs: number } {
  const toTs = Math.floor(now / HOUR_MS) * HOUR_MS;
  return { fromTs: toTs - ms, toTs };
}

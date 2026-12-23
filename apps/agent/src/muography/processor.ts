/**
 * The agent's muography lane (spec 0096 FR15): raw line → hit → device clock → accumulator →
 * outbox → cloud. It listens to the agent's raw lines (every line is already kept by the raw
 * layer), follows the agent's sessions, and uploads only hourly angular counts.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import {
  DEFAULT_RECONSTRUCTION,
  type ReconstructionConfig,
  type TelescopeGeometry,
} from "@muonhub/muography";
import type { v2 } from "@muonhub/shared";
import { MuographyAccumulator } from "./accumulator.js";
import { createHitParser, DeviceClock, tickUs, type HitParse } from "./hit-parser.js";
import { flushMuography, type MuographyOutbox } from "./outbox.js";

export interface MuographyProcessorOptions {
  readonly deviceType: v2.DeviceType;
  readonly streamId: string;
  readonly agentVersion: string;
  readonly synthetic: boolean;
  readonly outbox: MuographyOutbox;
  readonly provider: Pick<dp.DataProviderV2, "putMuographyHour"> | null;
  /** The telescope as it stands: a wrong tilt gives a wrong opacity, so there is no default. */
  readonly geometry: TelescopeGeometry;
  readonly reconstruction?: ReconstructionConfig;
  readonly now: () => number;
  readonly onError?: (error: unknown) => void;
}

export class MuographyProcessor {
  readonly accumulator: MuographyAccumulator;
  private readonly parse: (text: string) => HitParse;
  private readonly clock: DeviceClock;
  private session: string | null = null;
  hits = 0;
  uploaded = 0;

  constructor(private readonly o: MuographyProcessorOptions) {
    this.parse = createHitParser(o.deviceType);
    this.clock = new DeviceClock(
      o.deviceType.timeSource.rolloverBits,
      undefined,
      tickUs(o.deviceType),
    );
    if (o.geometry.channelMap.length !== o.deviceType.channels) {
      throw new RangeError(
        `the telescope assigns ${o.geometry.channelMap.length} channels and ${o.deviceType.id} has ${o.deviceType.channels}`,
      );
    }
    this.accumulator = new MuographyAccumulator({
      geometry: o.geometry,
      reconstruction: o.reconstruction ?? DEFAULT_RECONSTRUCTION,
      streamId: o.streamId,
      deviceType: o.deviceType,
      agentVersion: o.agentVersion,
      synthetic: o.synthetic,
      now: o.now,
    });
  }

  /** Feed one raw line of the session `sessionId` (null: no session open — ignored). */
  line(text: string, hostMs: number, sessionId: string | null): void {
    if (sessionId !== this.session) {
      this.enqueue(
        sessionId === null
          ? this.accumulator.endSession()
          : this.accumulator.startSession(sessionId),
      );
      this.clock.reset();
      this.session = sessionId;
    }
    if (sessionId === null) return;
    const r = this.parse(text);
    if (r.kind === "header") return;
    if (r.kind === "malformed") {
      this.accumulator.malformedLines++;
      return;
    }
    const before = this.clock.anomalies;
    const { deviceUs, epochMs } = this.clock.map(r.hit.tickUs, hostMs);
    this.accumulator.clockAnomalies += this.clock.anomalies - before;
    this.hits++;
    this.enqueue(
      this.accumulator.push(
        { channel: r.hit.channel, tUs: deviceUs, amplitude: r.hit.amplitude },
        epochMs,
      ),
    );
  }

  /** End the open session (source ended or agent stopping). */
  end(): void {
    this.enqueue(this.accumulator.endSession());
    this.session = null;
  }

  async flush(): Promise<number> {
    if (this.o.provider === null) return 0;
    const n = await flushMuography(this.o.outbox, this.o.provider, (e) => this.o.onError?.(e));
    this.uploaded += n;
    return n;
  }

  status(): Record<string, unknown> {
    return {
      hits: this.hits,
      completeMinutes: this.accumulator.completeMinutes,
      discardedMinutes: this.accumulator.discardedMinutes,
      lastMinute: this.accumulator.lastMinute,
      pendingHours: this.o.outbox.pendingCount(),
      uploadedHours: this.uploaded,
    };
  }

  private enqueue(hours: readonly v2.MuographyHour[]): void {
    for (const h of hours) this.o.outbox.enqueue(h);
  }
}

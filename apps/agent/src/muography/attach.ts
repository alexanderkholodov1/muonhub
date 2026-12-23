/**
 * Wires the muography lane to a running agent (spec 0096 FR15) when its device type produces
 * multichannel hits. The agent itself is unchanged: its raw layer keeps every line and its minute
 * records count hit lines; this lane adds the reconstructed tracks, uploaded hourly.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import type { TelescopeGeometry } from "@muonhub/muography";
import type { Agent } from "../agent.js";
import type { MuographyOutbox } from "./outbox.js";
import { MuographyProcessor } from "./processor.js";

export interface AttachOptions {
  readonly deviceType: v2.DeviceType;
  readonly streamId: string;
  readonly agentVersion: string;
  readonly synthetic: boolean;
  readonly geometry: TelescopeGeometry;
  readonly outbox: MuographyOutbox;
  readonly provider: Pick<dp.DataProviderV2, "putMuographyHour"> | null;
  readonly intervalMs?: number;
  readonly now?: () => number;
}

export function attachMuography(
  agent: Pick<Agent, "onRawLine" | "registerStatus" | "pipeline" | "finished" | "reporter">,
  o: AttachOptions,
): { processor: MuographyProcessor; stop: () => Promise<void> } {
  const processor = new MuographyProcessor({
    deviceType: o.deviceType,
    streamId: o.streamId,
    agentVersion: o.agentVersion,
    synthetic: o.synthetic,
    geometry: o.geometry,
    outbox: o.outbox,
    provider: o.provider,
    now: o.now ?? Date.now,
    onError: (error) =>
      agent.reporter.report("warn", "muography-upload", "muography hours not uploaded yet", {
        error: error instanceof Error ? error.message : String(error),
      }),
  });
  // Raw listeners run before the line is classified; the session is read once the agent has
  // classified the chunk (microtask), so a line belongs to the session that recorded it.
  const off = agent.onRawLine((line) => {
    queueMicrotask(() =>
      processor.line(line.text, line.hostTs, agent.pipeline.activeSession?.id ?? null),
    );
  });
  agent.registerStatus("muography", () => processor.status());
  const timer = setInterval(() => void processor.flush(), o.intervalMs ?? 60_000);
  timer.unref?.();
  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    off();
    processor.end();
    await processor.flush();
  };
  void agent.finished.then(stop);
  return { processor, stop };
}

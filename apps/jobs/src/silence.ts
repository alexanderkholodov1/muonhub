/**
 * Silence job (spec 0105 FR3), pure: whom to tell that a live stream stopped producing minutes.
 * Measured by the newest complete minute (`status.lastMinuteTs`), not the agent's heartbeat: a live
 * agent behind an unplugged detector is silent too. The id carries the stream and that minute, and
 * the store keeps a ledger of what it sent, so neither a rerun nor a deleted notification repeats
 * one silence. Only the owner is told: the agent's own account is an editor (spec 0084 FR23) and
 * nothing tells it apart from a person yet.
 */
import { v2 } from "@muonhub/shared";

export const DEFAULT_SILENCE_MS = 15 * 60_000;

export interface SilenceInput {
  streams: readonly v2.Stream[];
  /** Who owns each station now; a stream keeps the owner it was created with. */
  owners: ReadonlyMap<string, string>;
  /** The newest complete minute of each stream, or undefined when it never produced one. */
  lastMinute: ReadonlyMap<string, number | undefined>;
  now: number;
  thresholdMs?: number;
}

export interface Delivery {
  uid: string;
  notification: v2.Notification;
}

export function silenceDeliveries(input: SilenceInput): Delivery[] {
  const threshold = input.thresholdMs ?? DEFAULT_SILENCE_MS;
  const out: Delivery[] = [];
  for (const stream of input.streams) {
    // History streams never report; a stopped stream is silent on purpose.
    if (stream.status !== "active" || stream.origin === "import") continue;
    const seen = input.lastMinute.get(stream.id);
    if (seen === undefined || input.now - seen < threshold) continue;
    const uid = input.owners.get(stream.stationId);
    if (uid === undefined) continue;
    const notification = v2.NotificationSchema.parse({
      schemaVersion: 2,
      id: `silence-${stream.id}-${String(seen)}`,
      kind: "silence",
      streamId: stream.id,
      stationId: stream.stationId,
      since: seen,
      createdAt: input.now,
    });
    out.push({ uid, notification });
  }
  return out;
}

/** Ids of the mirrored sessions; the minute mapping itself is shared (`v2.mapV5Minute`). */
import { v2 } from "@muonhub/shared";

export const mapMinute = v2.mapV5Minute;
export const sessionStartMs = v2.v5SessionStartMs;

export function v6SessionId(v5SessionKey: string): string {
  return `v5-${v5SessionKey.replace(/[^A-Za-z0-9-]/g, "-")}`;
}

/** Whether a secret file is readable only by its owner (specs 0087 FR11, 0104). */
import { statSync } from "node:fs";

/**
 * The mode when others can read the file, else null. Windows has no POSIX mode (Node always reports
 * 666 there): the access list the installer puts on the state directory protects its files.
 */
export function openToOthers(
  path: string,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (platform === "win32") return null;
  const mode = statSync(path).mode & 0o777;
  return (mode & 0o077) === 0 ? null : mode.toString(8);
}

/**
 * Paths and local socket addresses per platform (spec 0104 FR1, FR2). Pure: the platform and the
 * environment are arguments, so every platform is tested on any machine.
 */
import { createHash } from "node:crypto";
import { posix, win32 } from "node:path";

export interface Layout {
  configPath: string;
  stateDir: string;
  runtimeDir: string;
}

export function defaultLayout(
  platform: string = process.platform,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Layout {
  if (platform === "win32") {
    const base = win32.join(env["ProgramData"] ?? "C:\\ProgramData", "MuonHub");
    return {
      configPath: win32.join(base, "agent.json"),
      stateDir: win32.join(base, "state"),
      runtimeDir: win32.join(base, "run"),
    };
  }
  if (platform === "darwin") {
    const base = "/Library/Application Support/MuonHub";
    return {
      configPath: posix.join(base, "agent.json"),
      stateDir: posix.join(base, "state"),
      runtimeDir: posix.join(base, "run"),
    };
  }
  return {
    configPath: "/etc/muonhub/agent.json",
    stateDir: "/var/lib/muonhub",
    runtimeDir: "/run/muonhub",
  };
}

/**
 * The address of a local socket. Windows has named pipes, not socket files: the pipe name carries a
 * hash of the runtime directory, so two agents with different directories never share one. The raw
 * mirror socket is off on Windows (null): a pipe's default access lets every local user read it.
 */
export function socketAddress(
  runtimeDir: string,
  name: "control" | "raw",
  platform: string = process.platform,
): string | null {
  if (platform !== "win32") return posix.join(runtimeDir.replace(/\\/g, "/"), `${name}.sock`);
  if (name === "raw") return null;
  const tag = createHash("sha256").update(runtimeDir.toLowerCase()).digest("hex").slice(0, 8);
  return `\\\\.\\pipe\\muonhub-${tag}-${name}`;
}

/** POSIX file modes mean something here (not on Windows, where ACLs set by the installer apply). */
export function hasPosixModes(platform: string = process.platform): boolean {
  return platform !== "win32";
}

/** systemd creates the runtime directory on Linux; elsewhere the agent creates it. */
export function createsRuntimeDir(platform: string = process.platform): boolean {
  return platform !== "linux" && platform !== "win32";
}

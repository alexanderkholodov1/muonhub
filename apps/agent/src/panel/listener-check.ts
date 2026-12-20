/**
 * `panel-url` hands out the panel token, so it must first make sure the process that answers on the
 * panel port is ours. Without socket activation any local user could bind the port while the daemon
 * is down. We map the listening TCP socket to its inode (/proc/net/tcp), find every process holding
 * that inode (/proc/<pid>/fd) and require that all holders run as the service user (the only other
 * accepted holder is pid 1, which keeps the socket under `muonhub-agent-panel.socket`).
 * Needs root to see other users' descriptors, which `panel-url` already requires.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, readlinkSync } from "node:fs";

export interface ListenerCheck {
  ok: boolean;
  reason: string;
}

function portHex(port: number): string {
  return port.toString(16).toUpperCase().padStart(4, "0");
}

/** Inodes of sockets listening on 127.0.0.1:port (state 0A) in a /proc/net/tcp text. */
export function listeningInodes(procNetTcp: string, port: number): string[] {
  const out: string[] = [];
  for (const line of procNetTcp.split("\n").slice(1)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10 || f[3] !== "0A") continue;
    if (f[1] === `0100007F:${portHex(port)}`) out.push(f[9] as string);
  }
  return out;
}

export function uidOfUser(passwd: string, user: string): number | null {
  for (const line of passwd.split("\n")) {
    const f = line.split(":");
    if (f[0] === user && /^\d+$/.test(f[2] ?? "")) return Number(f[2]);
  }
  return null;
}

export function verifyPanelListener(
  port: number,
  user = "muonhub",
  procRoot = "/proc",
  passwdPath = "/etc/passwd",
): ListenerCheck {
  const uid = uidOfUser(readFileSync(passwdPath, "utf8"), user);
  if (uid === null) return { ok: false, reason: `the service user '${user}' does not exist` };
  const inodes = listeningInodes(readFileSync(`${procRoot}/net/tcp`, "utf8"), port);
  if (inodes.length === 0)
    return { ok: false, reason: `nothing listens on 127.0.0.1:${String(port)}` };
  const wanted = new Set(inodes.map((i) => `socket:[${i}]`));
  let ours = false;
  for (const pid of readdirSync(procRoot).filter((n) => /^\d+$/.test(n))) {
    let holds = false;
    try {
      for (const fd of readdirSync(`${procRoot}/${pid}/fd`)) {
        try {
          if (wanted.has(readlinkSync(`${procRoot}/${pid}/fd/${fd}`))) {
            holds = true;
            break;
          }
        } catch {
          // descriptor closed meanwhile
        }
      }
    } catch {
      continue; // process gone, or not visible
    }
    if (!holds) continue;
    let puid = -1;
    try {
      const m = /^Uid:\s+(\d+)/m.exec(readFileSync(`${procRoot}/${pid}/status`, "utf8"));
      puid = m === null ? -1 : Number(m[1]);
    } catch {
      // unreadable: treated as foreign
    }
    if (puid === uid) ours = true;
    else if (!(pid === "1" && puid === 0)) {
      return {
        ok: false,
        reason: `process ${pid} (uid ${String(puid)}) holds port ${String(port)}, not the '${user}' service`,
      };
    }
  }
  return ours
    ? { ok: true, reason: "" }
    : {
        ok: false,
        reason: `no '${user}' process holds port ${String(port)} (is the service running? could another user hold it?)`,
      };
}

// ── Windows and macOS (spec 0104) ─────────────────────────────────────────────────────────────

/** LOCAL SERVICE, the account the Windows scheduled task runs the agent as. */
export const WINDOWS_SERVICE_SID = "S-1-5-19";
export const MACOS_SERVICE_USER = "_muonhub";

/** Every holder must be the service: `holders` are the owners (SID or uid) of the listening sockets. */
export function judgeHolders(
  holders: readonly string[],
  service: string,
  port: number,
): ListenerCheck {
  if (holders.length === 0) {
    return { ok: false, reason: `nothing listens on 127.0.0.1:${String(port)}` };
  }
  const foreign = holders.find((h) => h !== service);
  return foreign === undefined
    ? { ok: true, reason: "" }
    : { ok: false, reason: `port ${String(port)} is held by ${foreign}, not the agent's service` };
}

/** `lsof -F u` output → the uid of each listing process (`u<uid>` lines). */
export function parseLsofUids(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((l) => /^u\d+$/.test(l))
    .map((l) => l.slice(1));
}

/** One owner SID per line, as the PowerShell query prints them. */
export function parseSids(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^S-1-[0-9-]+$/.test(l));
}

/** Owners of the processes listening on 127.0.0.1:port; needs an administrator / root. */
export function verifyPanelListenerOn(
  platform: string,
  port: number,
  run: (cmd: string, args: string[]) => string = (cmd, args) =>
    execFileSync(cmd, args, { encoding: "utf8", timeout: 15_000 }),
): ListenerCheck {
  if (platform === "win32") {
    const script =
      `Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort ${String(port)} ` +
      `-ErrorAction SilentlyContinue | ForEach-Object { (Get-CimInstance Win32_Process ` +
      `-Filter "ProcessId=$($_.OwningProcess)" | Invoke-CimMethod -MethodName GetOwnerSid).Sid }`;
    const out = run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
    return judgeHolders(parseSids(out), WINDOWS_SERVICE_SID, port);
  }
  if (platform === "darwin") {
    const uid = run("id", ["-u", MACOS_SERVICE_USER]).trim();
    let out: string;
    try {
      out = run("lsof", ["-nP", `-iTCP@127.0.0.1:${String(port)}`, "-sTCP:LISTEN", "-F", "u"]);
    } catch {
      out = ""; // lsof exits 1 when nothing matches
    }
    return judgeHolders(parseLsofUids(out), uid, port);
  }
  return verifyPanelListener(port);
}

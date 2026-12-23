# Agent operations guide

How to install, run, observe, and recover the MuonHub agent on a Linux machine (Ubuntu x64 first).
Spec: [`specs/0087-agent-daemon/spec.md`](../../specs/0087-agent-daemon/spec.md); decision:
[ADR-007](../decisions/adr/007-agent-runtime-headless-daemon.md). Code: [`apps/agent`](../../apps/agent).

## What runs where

| Item | Location |
|---|---|
| Service | `muonhub-agent.service`, user `muonhub`, groups `muonhub` + `dialout` |
| Node runtime | `/opt/muonhub/node` (official bundle, checksum verified by the installer) |
| Agent code | `/opt/muonhub/agent` |
| Configuration | `/etc/muonhub/agent.json` (root:muonhub, 0640) |
| State (private, 0700) | `/var/lib/muonhub`: `agent.db` (SQLite, all raw lines), `credentials` (refresh token, 0600), `panel-token` (0600), `binding.json`, `raw/*.log` |
| Runtime (0750, group `muonhub`) | `/run/muonhub/raw.sock` (raw mirror) and `control.sock` (used by `muonhub-agent status`), both 0660 |
| Panel port | `muonhub-agent-panel.socket` holds `127.0.0.1:8787` and passes it to the daemon (socket activation), so the port stays reserved across restarts |
| Command | `/usr/local/bin/muonhub-agent` |

## Install (Ubuntu x64)

On a build machine (or the target, if it has Node 24 and pnpm 11):

```bash
pnpm install && pnpm build
pnpm --filter @muonhub/agent deploy --prod /tmp/agent-bundle     # self-contained, production deps only
tar -czf agent-bundle.tar.gz -C /tmp agent-bundle
```

Copy `agent-bundle.tar.gz` and `apps/agent/deploy/` to the target and run:

```bash
sudo ./deploy/install.sh --bundle agent-bundle.tar.gz \
     --serial /dev/serial/by-id/usb-...      # stable path of the detector
     [--bundle-sha256 <hex>]                  # refuse the bundle unless this SHA-256 matches
```

`--serial` must match `^/dev/serial/by-id/[A-Za-z0-9._:+-]+$`. Record the bundle hash when you build it
(`sha256sum agent-bundle.tar.gz`) and pass it with `--bundle-sha256` when the file travels.

The installer downloads the Node.js 24 bundle and **refuses to continue unless its SHA-256 matches the
published `SHASUMS256.txt`** and, when `gpg` is installed, **stops if the GPG signature of that file cannot be verified**
(import the [Node release keys](https://github.com/nodejs/release-keys) first; `--skip-gpg` is an
explicit opt-out). It extracts the runtime without the archive's owners and makes it `root:root`, creates the `muonhub` user (group `dialout`), installs the hardened unit, and starts the
service once `/etc/muonhub/agent.json` has no `REPLACE` placeholders left. Find the serial path with
`ls -l /dev/serial/by-id/`. Never configure `/dev/ttyACM0`: the number changes on replug.

Configuration reference: `deploy/agent.example.json` and `apps/agent/src/config.ts` (validated at
start; unknown keys are rejected). The device type is one of the built-in ones (`munra`,
`cosmicwatch-v3x`, `cosmicwatch-v2`). Baud rate comes from the device type (9600) unless `source.baud`
is set.

## Install on Windows or macOS (spec 0104)

The same bundle (`agent-bundle.tar.gz`, built as above on any machine) runs on Windows x64 and on
macOS (Apple silicon or Intel). Find the detector's USB serial number with `muonhub-agent ports`
(or, before installing, from the device manager / System Information) and configure the device as
`usb-serial:<number>`: the agent then finds it whatever `COM` number or `/dev/cu.*` name it gets.

| | Windows x64 | macOS |
|---|---|---|
| Installer | `deploy\windows\install.ps1` (administrator PowerShell) | `sudo deploy/macos/install.sh` |
| Run once, unsigned | `powershell -ExecutionPolicy Bypass -File .\install.ps1 -Bundle .\agent-bundle.tar.gz -Serial usb-serial:<n>` | `sudo ./install.sh --bundle agent-bundle.tar.gz --serial usb-serial:<n>` |
| Try first | `-DryRun` (changes nothing) | `--dry-run` |
| Configuration | `%ProgramData%\MuonHub\agent.json` | `/Library/Application Support/MuonHub/agent.json` |
| State (tokens, SQLite, raw files) | `%ProgramData%\MuonHub\state` (SYSTEM, Administrators; LOCAL SERVICE modifies) | `…/MuonHub/state` (0700, `_muonhub`) |
| Service | scheduled task "MuonHub agent", at startup, as LOCAL SERVICE, restarted every minute | launchd daemon `muonhub.agent`, as `_muonhub`, `KeepAlive` |
| Status | `muonhub-agent status` in an administrator terminal (control named pipe) | `sudo muonhub-agent status` |
| Logs | Task Scheduler history; `state\raw\*.log` | `/Library/Logs/MuonHub/agent.log` |
| Clock | `w32tm` (synchronized or not; no offset claimed) | not readable: minutes say `none` unless `clock.rtc` is set |

The Node.js runtime is checked against nodejs.org's `SHASUMS256.txt` (and its GPG signature on
macOS when `gpg` is installed). The scripts are not signed (no paid certificates): Windows may show
SmartScreen; `-ExecutionPolicy Bypass` applies to that one run only. Differences from Linux: on
Windows there is no live raw socket (a named pipe would be readable by every local user); the raw
files are written as usual. The macOS installer has not yet run on a Mac: its first laboratory
installation is its check.

## First-time setup (sign in, station, device, stream)

```bash
sudo muonhub-agent panel-url        # prints http://127.0.0.1:8787/auth?token=...
muonhub-agent status                # status JSON over /run/muonhub/control.sock (root or group muonhub)
ssh -L 8787:127.0.0.1:8787 <host>   # from your laptop, then open the printed address
```

**Panel port protection.** The installer enables `muonhub-agent-panel.socket`; systemd keeps
`127.0.0.1:8787` bound and passes it to the daemon, so another local user cannot take the port while
the daemon restarts and collect the token. If you change `panel.port`, edit `ListenStream` in the
socket unit as well. Without systemd (development), `panel-url` verifies through `/proc` that the
process listening on the port runs as `muonhub` (or is systemd) and refuses to print the token
otherwise; `--skip-listener-check` disables this for a dev run. A wrong token costs the caller a
short delay; there is no lockout, so nobody can lock the administrator out.

The token is exchanged once for a session cookie and disappears from the address bar. It is never
written to the journal; do not share the URL. In **Setup**: sign in, pick or create a station
(**visibility has no default; choose it**, and the public location precision), then the device (type,
geometry) and stream. The password is used once and discarded; only a refresh token is kept in
`/var/lib/muonhub/credentials` (mode 0600). The agent restarts itself to bind the new stream.

**Which account.** The recommended identity is a **dedicated per-machine account** (for example
`agent-usfq-lab@...`) that the station owner adds as an **editor**. The owner revokes the machine at
any time by removing that membership. Using the owner's own account works but a compromised machine
would then control the whole account. No service-account or admin keys exist on the machine.

## Observe

```bash
systemctl status muonhub-agent
journalctl -u muonhub-agent -f            # errors: journalctl -u muonhub-agent -p err
sudo muonhub-agent status                 # JSON status of the running daemon
tail -f /var/lib/muonhub/raw/$(date -u +%F).log        # every raw line, daily files (needs access to the state dir)
sudo -u muonhub socat - UNIX-CONNECT:/run/muonhub/raw.sock   # live raw mirror, no need to stop the agent
```

Status labels you must not confuse: **device disconnected** (port gone, retrying 1 s to 30 s),
**device silent** (port open, no bytes for the silence window, default 120 s; after a second window the
port is reopened), and a **measured low rate** (data flowing). A silent device never produces
"zero-count" minutes. Other alarms shown in the panel and written to the journal at error level:
signed out, parked items, disk low, storage stopped, clock not synchronized, port busy (panel,
v5 bridge), restarts.

## Recovery runbook

| Symptom | What it means | Action |
|---|---|---|
| "signed out - data stored locally" | No valid session (reboot without restore, token revoked, password changed). Recording continues; the outbox is **paused**, nothing is parked or lost. | Panel > Setup > sign in again. Pending items upload once, in order. |
| Parked items (panel > Outbox, alarm after 1 h) | The backend rejected a write with a valid session (permission, validation, conflict). Never retried blindly, never dropped, does not block later items. | Read the reason; fix rights/data; **Retry** in the panel or `sudo -u muonhub muonhub-agent outbox retry`. **Export** as JSON lines with `outbox export file.jsonl`. |
| "disk low" | Free space under 2 GB (configurable). | Free space. At 200 MB the session ends with `storageError` and acquisition stops cleanly (no restart loop); it resumes when space is available again. Raw data is never deleted by the agent. |
| "device silent" | Port open, nothing arriving. | Check the detector power and cable; the agent reopens the port by itself. |
| "v5 bridge port busy" / panel port busy | Another process holds 8765 (for example the old Python bridge), or 8787 in a run without the socket unit. Recording is unaffected. | Stop the other process; the agent retries every 10 s. |
| Machine rebooted, clock not yet synchronized | Minutes are **held** until `timedatectl` reports `NTPSynchronized=yes` (up to 10 min); after that they are produced with `timeProvenance.source: "none"`, never labelled `ntp`. | Check NTP (`timedatectl`, `chronyc tracking`). |
| Process killed or power cut | On start the open session is closed (`powerLoss` if the last raw line predates the boot, otherwise `unknown`), the minute that was only in memory is counted as discarded, and the hour summary is rebuilt from the minutes stored locally. Raw lines remain. | None. |

## A station without a network (spec 0100)

Recording needs no network: minutes wait in the local outbox. For a station that never connects:

- **Clock.** With a GPS receiver and its PPS line disciplining chrony (reference `PPS`, `GPS`,
  `NMEA`, `GPSD` or `SHM0/1` in `chronyc tracking`), minutes carry `timeProvenance.source: "gps"`.
  With only a battery-backed real-time clock, set `clock: { rtc: true }` in the configuration:
  minutes then say `rtc` (time kept since the RTC was last set; no offset is claimed) instead of
  `none`. An RTC is the minimum; GPS PPS is recommended.
- **Carry the data.** On the station: `sudo -u muonhub muonhub-agent bundle export /media/usb/bundle-1`
  writes everything waiting for upload into a new folder sealed by `SHA256SUMS` (check it anywhere
  with `sha256sum -c SHA256SUMS`), with each session's time provenance and the clock log.
- **Upload it.** On a connected machine whose agent is bound to **the same stream**:
  `muonhub-agent bundle import /media/usb/bundle-1`. The bundle is refused if a file changed, a
  file is missing or added, or it holds another stream's data. Items already queued are skipped,
  and minutes are write-once on the server, so importing twice, or a station that later connects
  and uploads by itself, never duplicates data. Minutes keep their true timestamps.

## Import a historical file (spec 0103)

On a bound, signed-in agent, as the agent's user (its state directory is private) and with a file
that user can read: `sudo -u muonhub muonhub-agent import <file> --dry-run` first, then without
`--dry-run`. The file goes through the agent's own parser and minute aggregation into a **history
stream** of the agent's station (created on the first upload; the agent never writes a live
stream's past). Formats, detected from the first lines (`--format` overrides):

| Format | Lines | Time of each line |
|---|---|---|
| `agent-mirror` | `<ISO UTC>\t<raw>` (`raw/*.log`) | its own |
| `v5-bridge` | `YYYY-MM-DD HH:MM:SS.mmm\t<raw>` (v5 `serial_bridge.py`) | its own, in the lab's zone: `--utc-offset -05:00` |
| `detector-log` | bare detector lines | `--- Log started … at <time> ---` (zone-less: `--utc-offset`) or `--start <ISO with zone>`, plus the device clock |

A file can be gzip-compressed; a ZIP must be extracted first. The import is refused when under
80 % of its lines parse with the station's device type, or when its upload would cost over 15 000
Firestore writes (split the file). `--stream <id>` adds a file to an existing history stream of the
station, only where that stream holds no minutes yet. Each file is staged in
`<stateDir>/imports/<hash>/`; the same command resumes an interrupted upload or does nothing once
done, and a file already imported from another machine is found on the server and not uploaded
again. If the server refuses items the command lists them and exits 1. With `--stream`, a file older
than that stream's first minute is refused item by item: import it into a new history stream.

### The history of a v5 profile (spec 0111)

`muonhub-agent import <export.json>` lists the profiles of a v5 database export (Firebase console,
Realtime Database, "Export JSON"). Then, first as a dry run:

```bash
muonhub-agent import export.json --v5-profile <name> --until <ISO with zone> --dry-run
```

`--until` is the moment v6 began to record that detector. The report counts every minute that is
imported, repeated, refused or left out. A history over the daily limit goes in parts, with `--from`
and `--until`, each into its own history stream or, from the second on, with `--stream <id>`. Cut it at the start
of a UTC hour.

## Revoke a machine

1. Remove the agent account's membership of the station (or disable the account, or change its
   password, in Firebase Authentication). Its writes are denied from then on.
2. On the machine: `sudo systemctl stop muonhub-agent && sudo rm /var/lib/muonhub/credentials`.
   The stored refresh token is useless once the account is removed or disabled.

## Capture a new device format

```bash
sudo systemctl stop muonhub-agent     # only one process may hold the port
muonhub-agent capture --port /dev/serial/by-id/usb-... --baud auto --minutes 2 --out capture.raw
# while the daemon runs, read its raw mirror instead:
muonhub-agent capture --from-socket /run/muonhub/raw.sock --minutes 2 --out capture.raw
```

It scans 9600, 19200, 38400, 57600 and 115200 baud, prints a hex dump and per-column statistics
(numeric range, monotonic, constant), **proposes** a device type (a suggestion only), and writes the
raw bytes as a test fixture. It refuses to run while the daemon holds the same port.

## v5 compatibility bridge

For the period until the M7 cutover the agent can serve the v5 website: set
`"bridge": {"enabled": true, "port": 8765}`. It speaks exactly the v5 protocol
(`bridge_info`, one `serial_data` per raw line, `ping`/`pong`, `status`), listens on `127.0.0.1` only,
checks `Host` and `Origin` (allowlist `bridge.allowedOrigins`; a missing `Origin` is refused and `"null"` is not allowed unless you add it explicitly), accepts only `ping` and `status`, caps
frames at 4 KB and clients at 4, and disconnects slow clients. Stop the old Python bridge first: both
cannot hold port 8765.

## 72-hour validation (spec 0087)

On the lab PC, with the real CosmicWatch: USB unplug/replug (remote `unbind`/`bind`, and once
physically), a one-hour network cut (a temporary firewall rule blocking only Firebase hosts), an agent
restart and a machine reboot. Pass criteria: only complete minutes; gaps exactly at the disruption
windows; zero duplicates; cloud minute counts equal the local raw log counts per minute; nothing lost
across the offline hour; session restored after the reboot without manual action; v5 kept recording
through the bridge; measured writes and bytes per stream-day recorded in `docs/audit/`.

## Free-tier budget (ADR-005), per stream-day (estimates; measured in step 10)

About 1 440 minute records, 17 280 live batches (5 s), 1 440 status heartbeats on the Realtime
Database; about 24 day-summary updates and a few session writes on Firestore; one persistent
connection per agent. The live window is bounded at 10 minutes. Live batches and heartbeats are best
effort and are not queued: a failed one is dropped and counted (`droppedLiveBatches`,
`droppedHeartbeats`).

## Complete recordings in your own project (spec 0109)

Connect the project first on the website (Account, Your own storage service). Then, on the recording
computer, as the service user:

```bash
sudo -u muonhub muonhub-agent own-storage connect --project my-project --api-key AIza... --email me@example.org
sudo systemctl restart muonhub-agent
```

The password is asked for and never stored. `own-storage status` says where the recordings go, and
`own-storage disconnect` sends the new ones back to MuonHub.

## A muograph

The hits of a muograph are always recorded. To publish tracks the agent must know the telescope as it
is mounted, in its configuration:

```json
"muography": {
  "label": "roof-east",
  "nx": 5, "ny": 5,
  "pitchCm": 5, "stripWidthCm": 5,
  "stationZCm": [0, 50],
  "pointing": { "zenithDeg": 60, "azimuthDeg": 90 }
}
```

Without `channelMap` the channels go station by station, X strips then Y strips. If yours are wired
otherwise, list one entry per channel, in order: station, axis and strip, for example `"0x3"`. When
the telescope is moved or tilted, change `pointing` and restart the agent.

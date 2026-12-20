# 0104 — The agent on Windows and macOS

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Adjutant (writes, implements); security and code reviewers before the PR
- **Depends on:** spec 0087 (agent), ledger [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md)
  B-M4-03 and D3 ("agent builds for Windows and macOS: Node, same code"),
  [`docs/operations/AGENT.md`](../../docs/operations/AGENT.md)

## Context

A laboratory that records without Ubuntu runs the same agent code on Windows or macOS. Run on
Windows (2026-12-20), the agent records, but four parts assume Linux: its Unix sockets (control and
raw mirror) fail with `EACCES`; the clock probe calls `timedatectl` and `chronyc`; the default paths
are Linux paths; and the installer, the service and the file permissions are systemd and POSIX. The
serial library ships prebuilt binaries for `win32-x64` and `darwin-x64+arm64`, so one bundle serves
every platform.

## Functional requirements

- **FR1 — Paths per platform** (`apps/agent/src/platform/`): default configuration file, state and
  runtime directories:
  - Linux: `/etc/muonhub/agent.json`, `/var/lib/muonhub`, `/run/muonhub` (unchanged);
  - Windows: `%ProgramData%\MuonHub\agent.json`, `…\state`, `…\run`;
  - macOS: `/Library/Application Support/MuonHub/agent.json`, `…/state`, `…/run`.
  Off Linux the agent creates the runtime directory itself (systemd does it on Linux).
- **FR2 — Local sockets.** On Windows the control socket is the named pipe
  `\\.\pipe\muonhub-<8 hex of the runtime directory's hash>-control`, used by `muonhub-agent
  status` as well. The raw mirror socket is off on Windows: a named pipe's default access lets every
  local user read it, which the Linux socket (0660) does not; the raw mirror files are written as on
  Linux. Modes (`chmod`) are applied only on Linux and macOS.
- **FR3 — Clock.** Windows: `w32tm /query /status` (needs no administrator) — synchronized when its
  leap indicator is 0–2 and its stratum is above 0, read by line position because the labels are
  translated; the offset is not claimed. macOS has no read-only probe of its time service: minutes
  carry `source: "none"`, as on any machine whose synchronization cannot be read, unless the
  station declares an RTC.
- **FR4 — Serial device by serial number.** `source.path` may be `usb-serial:<serial number>`: the
  agent opens the port whose USB serial number matches, so a re-plugged detector is found under a
  new `COM` number (Windows) or `/dev/cu.*` name (macOS). A plain path still works.
- **FR5 — Windows installer** (`apps/agent/deploy/windows/install.ps1`, administrator): Node.js 24
  `win-x64` zip verified against the published `SHASUMS256.txt`; the agent bundle (optionally
  checked against `-BundleSha256`); `%ProgramData%\MuonHub` with inheritance removed and access only
  for SYSTEM, Administrators and the service account; the configuration from the example when
  absent; a scheduled task at startup, as `NT AUTHORITY\LocalService`, restarted on failure.
  `-DryRun` prints every step and changes nothing.
- **FR6 — macOS installer** (`apps/agent/deploy/macos/install.sh`, `sudo`): Node.js 24
  (`darwin-arm64` or `darwin-x64`) verified the same way; a hidden role account `_muonhub`; the
  directories as 0750/0700 owned by it; a `launchd` daemon with `KeepAlive`. `--dry-run` as above.
- **FR8 — `panel-url` off Linux.** Before printing the panel token it checks that the process
  listening on the panel port runs as the service: on Windows its owner SID is LOCAL SERVICE
  (`Get-NetTCPConnection` and the process owner, by SID so any language works); on macOS its uid is
  `_muonhub` (`lsof`). Checked on Windows: a daemon run by another account is refused, naming it.
- **FR7 — Unsigned scripts.** Code-signing costs money (B-P-03, nothing paid): the guide says how
  to run an unsigned script once (`powershell -ExecutionPolicy Bypass -File …`) and how to allow the
  Node runtime past Gatekeeper.

## Non-functional requirements

- No new dependency and no third-party service wrapper (NSSM, WinSW, node-windows).
- **Security (ADR-009):** the refresh token (`credentials`) and the panel token live in the state
  directory, readable only by the service account and administrators (ACLs on Windows, 0700 on
  macOS). The panel listens on `127.0.0.1` only, as on Linux.

## Design / approach

`apps/agent/src/platform/`: `paths.ts` (FR1, FR2: defaults and socket addresses), `clock.ts`
(FR3, the parsers pure and tested); `sources/serial.ts` resolves FR4; `deploy/windows/`,
`deploy/macos/`; `docs/operations/AGENT.md` gains a Windows and a macOS section.

## Acceptance criteria (verifiable)

- [x] CA1: unit tests: default paths and socket addresses per platform; the `w32tm` parser
      (synchronized, not synchronized, translated labels); `usb-serial:` resolution.
- [x] CA2: on Windows (2026-12-20), the daemon from the build with a virtual source stores its raw
      lines (SQLite and the raw files, no socket error), answers its panel on `127.0.0.1` and
      `muonhub-agent status` reads its control pipe. (Unbound, it stores no minutes; the minute
      pipeline is the same code, tested on this Windows machine by the agent's integration tests.)
- [x] CA3: `install.ps1 -DryRun` runs on Windows and lists its steps, and refuses a bad device
      path and a non-administrator run; `install.sh --dry-run` runs and refuses a `tty.*` path
      (macOS itself is checked at the laboratory).
- [x] CA4: typecheck · lint · build · tests green (agent 132 + 15 skipped).

## Validation in practice

At the laboratory, a Windows PC and a Mac each run the installer, record a MuNRa for a day, and
their minutes match those of the Ubuntu station within the counting uncertainty.

## Out of scope

Signed installers, an `.msi` or `.pkg`, auto-update, ARM Windows, App Check tokens from the agent
(needed before App Check enforcement, spec 0099 FR12).

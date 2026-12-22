# Cutover — from v5 to v6 (backlog B-M7-02)

> Status: procedure written 2026-12-19; **never executed without the maintainer**. It touches production:
> the laboratory detector that v5 records. Each step names who does it and how to undo it.

## What changes and what does not
- **Changes:** the program that reads the detector's serial port. Today v5 reads it in Chrome (Web Serial) on
  the display-case PC (`ec11t1399`, `/dev/ttyACM0`). After the cutover the MuonHub agent is the only reader;
  it records to `muonhub` and serves every line to v5 through its v5-compatible bridge
  (`ws://localhost:8765`, `apps/agent/src/bridge-v5`), so v5 keeps recording in parallel.
- **Does not change:** v5's site (`munhub-lab.web.app`), its Firebase project (`munhub-1`) and its data. v5
  stays online until the maintainer retires it.

## Before (any day, nothing interrupted)
1. Agent installed on the PC as a service but **stopped**, signed in with the station owner's account
   (`docs/operations/AGENT.md`). Station, device and stream exist in `muonhub`.
2. A capture with the raw mirror method (usbmon, read-only, his authorization) confirms the format matches the
   device type's fixture.
3. Rehearsal on the emulators with the virtual detector through the bridge: v5's page connected to the bridge
   shows events (`pnpm --filter @muonhub/agent test` covers the bridge protocol).
4. The dry run of the v5 import (`muonhub-agent import … --v5-profile … --dry-run`, `AGENT.md`) on an
   export of the database agrees with the minutes v5 shows.

## The switch (with him present or on the line; about five minutes without recording)
| # | Step | Undo |
|---|---|---|
| 1 | Note the last complete minute v5 shows | — |
| 2 | In Chrome, disconnect v5 from the port (its "disconnect" control); close the tab | Reconnect in Chrome |
| 3 | `sudo systemctl start muonhub-agent` (sudo named and authorized by him) | `sudo systemctl stop muonhub-agent`, reconnect Chrome |
| 4 | `muonhub-agent status`: port open, lines arriving, outbox draining | as 3 |
| 5 | Open v5 in Chrome with its bridge source pointed at `ws://localhost:8765`; v5 shows events again | as 3 |
| 6 | After two complete minutes: the v6 minute and the v5 minute agree in count (± lines lost during step 2–3 only) | as 3 |

The minutes around the switch are partial in both systems and are discarded by both (complete minutes only).

## After
- 72 hours side by side; compare v5 and v6 minute counts daily (the agent's reconciliation report).
- Then the v5 → v6 migration of history (`muonhub-agent import --v5-profile`, spec 0111) brings every older v5 minute
  into its v6 stream, marked with its v5 provenance.
- v6 goes live at `muonhub.web.app` with the maintainer's merge of `v6.0.0`; v5 remains readable.

## Rollback at any point
Stop the agent, reconnect v5 in Chrome directly to the port. v5's data was never touched; the minutes recorded
by v6 meanwhile stay in `muonhub`.

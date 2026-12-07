# MuonHub — Status

_Last updated: 2026-12-06 · last release `v6.0.0-alpha.0.4.3` · next `v6.0.0-beta.1` · branch
`v6.0.0-alpha.0.4.3/toward-v6.0.0-beta.1`_

Versions, branches and releases follow CASPIAN (ADR-010); the plan is
[`product/ROADMAP.md`](product/ROADMAP.md). Production is v5 on `munhub-lab.web.app`, untouched.

## Releases

| Release | Scope | State |
|---|---|---|
| `v6.0.0-alpha.0.4.3` | Foundation (former M0) | ✅ released 2026-10-04 (PR [#57](https://github.com/alexanderkholodov1/MuonHub/pull/57)) |
| **`v6.0.0-beta.1`** | Perfect what exists: the work of M1 and M2, the remaining public pages, polish, accounts, CASPIAN versioning | 🔄 in progress — plan [`product/plans/v6.0.0-beta.1.md`](product/plans/v6.0.0-beta.1.md) |
| Next betas | The agent at the laboratory; science; open platform — each planned in the chat | ⏳ |
| `v6.0.0` | v5 → v6 migration; v6 replaces v5 in production | ⏳ his decision |
| Parallel projects | Seismic channel, muography ([`product/parallel/`](product/parallel/)) | ⏸ parked until he says |

## `v6.0.0-beta.1` progress

| # | Step | State |
|---|---|---|
| 1 | CASPIAN versioning (ADR-010) | ✅ |
| 2 | Roadmap rewritten; parallel projects | ✅ |
| 3 | Branch up to date; useless tests and CI removed; every suite runs on Windows, macOS, Linux | ✅ CI green on GitHub |
| 4 | Accounts in Firebase (`muonhub-dev`: email and password, Google) | ✅ |
| 5 | Remaining public pages (science, about, join, data) — spec 0093 | 🔄 built; waits for his review on localhost |
| 6 | Polish what exists, phone and computer | ⏳ |
| 7 | Independent review | ⏳ |
| 8 | Beta on a temporary link in `muonhub-dev` | ⏳ |
| 9 | Pull request `v6.0.0-beta.1` | ⏳ his yes |

What the release already contains (built as M1 and M2): contracts v2, corrected physics, the
simulator, data layer and security rules v2 (deployed to `muonhub`), the headless agent; accounts,
stations, devices, streams and sharing with member names (public profiles), the stream dashboard,
the network map, the landing page with the live laboratory detector; end-to-end and accessibility
suites. Details: [`product/plans/M1-core-agent.md`](product/plans/M1-core-agent.md),
[`product/plans/M2-web-platform.md`](product/plans/M2-web-platform.md).

## Resume here (2026-12-06, end of session)

1. **His rule: v6 is based on v5** — everything v5 has, plus the new; every difference written,
   justified and decided by him. The v5 inventory is in
   [`archive/v5/inventory/`](archive/v5/inventory/README.md) (about 2 000 lines, `file:line`).
   **Next:** the v5↔v6 parity matrix described there (started, not written; do it reading both codes,
   with few or no subagents — he asked to keep their cost down).
2. **Dead time of the MuNRa firmware:** measured on the real detector — per-event µs, as v5 reads it.
   To fix, with the physicist's review: the MuNRa device type (`packages/shared/src/v2/device-types/
   builtin.ts`, still "cumulative, unverified"), the agent's aggregator (live time = 60 s − Σ dead
   time per event), parser fixtures from the real capture; ADC2 (reaches 4095) and the amplitude
   unit (0.3–15.4) also to verify. Agreed with him; not started.
3. **Laboratory, reached over Tailscale** (tailnet `muonhub@`, user `hs-516`, password in the
   main checkout's `private/`): `ec11t1399` is the display case (main CosmicWatch on `/dev/ttyACM0`,
   read by v5 in Chrome); `hs-516` the internal lab for other detectors and experiments. Read the
   detector without interrupting v5 with usbmon; **every sudo use only with his explicit
   authorization, naming the action.** Captures and scripts: `private/captures/`.
4. **Then:** the agent as the only reader of the port, with its raw mirror (log and socket) —
   already built (spec 0087), to be tested at the laboratory; he asked for it.
5. Still pending from before: his review of the spec 0093 pages (`pnpm --filter @muonhub/web
   dev:local`, Demo button on `/signin`), then step 6.

## Quality gates

| Gate | State |
|---|---|
| CI on GitHub (typecheck · lint · format · build · test, data-provider and agent emulator tests, web end-to-end, gitleaks) | ✅ green on the milestone branch **[verified]** |
| The same steps locally, on Windows | ✅ **[verified by running]** |

## Open questions for the maintainer

1. **The two new instruments** (seismic sensor, muograph): the lab PCs are reachable since
   2026-12-06 (see "Resume here"); their projects stay parked until he says.

**Open, decided later:**
1. Public live demo mechanism (ADR-005 §6, Proposed): decided by measuring REST requests against
   the Realtime Database connection limit at the laboratory.
2. The first station's barometric reference: its barometer reads ≈ 768 hPa (≈ 2.4 km), not the
   ≈ 730 hPa of central Quito; P₀ will be the station's own long-term mean (B-M1-08, B-M1-35).
3. Whether a recipient must accept an ownership transfer.

**Decided 2026-12-05:** CASPIAN versioning and release-gated validation (ADR-010); first release
`v6.0.0-beta.1`; public profiles (member names) ship in it; OpenFreeMap for map tiles; betas on
`muonhub-dev` (created by the maintainer that day); the seismic channel and muography parked as
parallel projects; the articles wait for his word. **2026-12-06:** the site's contact address is his Google
account; `main` keeps its history (no rewrite) and receives the merge when `6.0.0` is ready.

## Environment

See [`operations/ENVIRONMENTS.md`](operations/ENVIRONMENTS.md). Development runs on localhost against
the emulators (`infra/firebase/with-emulators.mjs`). Latest session:
[`audit/2026-12-05-SESSION-RECORD.md`](audit/2026-12-05-SESSION-RECORD.md).

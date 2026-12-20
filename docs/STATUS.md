# MuonHub — Status

_Last updated: 2026-12-20 · last release `v6.0.0-alpha.0.4.3` · next `v6.0.0-beta.1` · work branch
`v6.0.0-alpha.0.4.3/toward-v6.0.0` (everything agreed for `v6.0.0`)_

Versions, branches and releases follow CASPIAN (ADR-010); the plan is
[`product/ROADMAP.md`](product/ROADMAP.md). Production is v5 on `munhub-lab.web.app`, untouched.

## Releases

| Release | Scope | State |
|---|---|---|
| `v6.0.0-alpha.0.4.3` | Foundation (former M0) | ✅ released 2026-10-04 (PR [#57](https://github.com/alexanderkholodov1/MuonHub/pull/57)) |
| **`v6.0.0-beta.1`** | Perfect what exists: the work of M1 and M2, the remaining public pages, polish, accounts, CASPIAN versioning | 🔄 in progress — plan [`product/plans/v6.0.0-beta.1.md`](product/plans/v6.0.0-beta.1.md) |
| Next betas | The agent at the laboratory; science; open platform — each planned in the chat | ⏳ |
| `v6.0.0` | v5 → v6 migration; v6 replaces v5 in production | ⏳ his decision |
| **`v6.0.0` branch** | Everything ever agreed, seismic channel and muography included (his order of 2026-12-19); no production, no PR | 🔨 branch `v6.0.0-alpha.0.4.3/toward-v6.0.0` — ledger [`product/plans/v6.0.0.md`](product/plans/v6.0.0.md) |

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

## Resume here (2026-12-20)

On branch `v6.0.0-alpha.0.4.3/toward-v6.0.0` (worktree `muonhub-v6`), his order: finish everything
agreed for `v6.0.0`, no production, no pull request; priority E, G, A, F. Ledger and its execution
log: [`product/plans/v6.0.0.md`](product/plans/v6.0.0.md). Session record:
[`audit/2026-12-20-SESSION-RECORD.md`](audit/2026-12-20-SESSION-RECORD.md).

1. **Built, waiting for his review on localhost** (`pnpm --filter @muonhub/web dev:local`): science
   (`/app/compare`, `/app/coincidences`, `/app/device`), muography (`/app/muography`), seismic
   channel (`/app/seismic`), device-type catalogue and terminal (`/app/device-types`, spec 0098),
   space weather and neutron monitors (`/app/external`, spec 0100), the admin area (`/app/admin`:
   usage and quotas, admins, audit log, review queue, announcements) and account deletion
   (`/app/account`), spec 0099. Agent: offline bundles and
   GPS/RTC time provenance (spec 0100); historical import `muonhub-agent import <file>` into
   history streams (spec 0103). App Check and Remote Config flags (spec 0099 Part 2; the admin
   area's Feature flags section). The agent on Windows and macOS with installers (spec 0104;
   macOS is checked at the laboratory). Manual jobs (silence alerts, usage readings, integrity
   checks) and the notification centre `/app/notifications` (spec 0105; the jobs' identity waits for
   his console steps, `operations/JOBS.md`). Docs: `science/MUOGRAPHY.md`, `science/OPEN-DATA.md`.
2. **Next, group E:** B-M4-05 vault tooling, B-M4-10/11 proofs of
   concept. Proposed for him: D12 (account deletion refused while the user owns stations), D13
   (flags in Remote Config), D14 (imported history in its own history stream). Then G (proofs of concept), A (v5 parity),
   F (migration tooling, never executed).
3. **Deep audit of the tests** (his words, 2026-12-20: "queda pendiente hacer auditoria profunda de
   las pruebas porque seguramente no todas son necesarias"): keep only the tests that guard real
   behaviour, remove the rest. Known case: `StreamDashboard.test.tsx` fakes a partial provider (the
   page's science panels log "is not a function"); giving it empty lists made the run hang. Not
   touched further, by his word ("deja a un lado las pruebas").
4. **Before any release PR:** physicist, security and code reviews; Spanish and polish only after
   his approval of each screen.

## Earlier (2026-12-18)

His order of 2026-12-18: build everything now; design, English, compatibility and CI polish come after
he approves the functionality.

1. **Done 2026-12-18:** MuNRa dead time per event, live time = 60 s − Σ d_i (physicist review: veto
   lifted after fixes; empty minutes and stalls stay nominal); the **v5↔v6 parity matrix**
   [`archive/v5/parity.md`](archive/v5/parity.md), checked against v5.4.5 (`b9462f1`, the last v5
   commit); from it, on the stream dashboard: amplitude and live-time charts, ranges 1 h – 30 days,
   custom day range, CSV download; an account page (display name).
2. **His decisions** (listed in the parity matrix): live-time correction instead of v5's mean dead
   time; public per-minute data for public stations; how people without Ubuntu record (agent for
   Windows); file import through the agent; deleting a station; the admin panel.
3. **Laboratory, reached over Tailscale** (tailnet `muonhub@`, user `hs-516`, password in the
   main checkout's `private/`): `ec11t1399` is the display case (main CosmicWatch on `/dev/ttyACM0`,
   read by v5 in Chrome); `hs-516` the internal lab. Read the detector without interrupting v5 with
   usbmon; **every sudo use only with his explicit authorization, naming the action.** Captures and
   scripts: `private/captures/`.
4. **Next at the laboratory:** the agent as the only reader of the port, with v5 in Chrome reading
   through the agent's v5 bridge (`ws://localhost:8765`), so v5 keeps recording; the switch is done
   with him, because it touches production.
5. His review of the spec 0093 pages and of today's dashboard (`pnpm --filter @muonhub/web
   dev:local`, Demo button on `/signin`, or the beta link), then polish (step 6).

## Quality gates

| Gate | State |
|---|---|
| CI on GitHub (typecheck · lint · build · test, data-provider and agent emulator tests, web end-to-end, gitleaks) | ✅ green on the milestone branch **[verified]** |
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

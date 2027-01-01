# MuonHub — Status

_Last updated: 2026-12-23 · last release `v6.0.0-alpha.0.4.3` · next `v6.0.0-beta.1` · work branch
`v6.0.0-alpha.0.4.3/toward-v6.0.0` (everything agreed for `v6.0.0`)_

Versions, branches and releases follow ADR-010; the plan is
[`product/ROADMAP.md`](product/ROADMAP.md). Production is v5 on `munhub-lab.web.app`, untouched.

## Releases

| Release | Scope | State |
|---|---|---|
| `v6.0.0-alpha.0.4.3` | Foundation (former M0) | ✅ released 2026-10-04 (PR [#57](https://github.com/alexanderkholodov1/MuonHub/pull/57)) |
| **`v6.0.0-beta.1`** | Perfect what exists: the work of M1 and M2, the remaining public pages, polish, accounts, versioning (ADR-010) | 🔄 in progress — plan [`product/plans/v6.0.0-beta.1.md`](product/plans/v6.0.0-beta.1.md) |
| Next betas | The agent at the laboratory; science; open platform — each planned in the chat | ⏳ |
| `v6.0.0` | v5 → v6 migration; v6 replaces v5 in production | ⏳ his decision |
| **`v6.0.0` branch** | Everything ever agreed, seismic channel and muography included (his order of 2026-12-19); no production, no PR | 🔨 branch `v6.0.0-alpha.0.4.3/toward-v6.0.0` — ledger [`product/plans/v6.0.0.md`](product/plans/v6.0.0.md) |

## `v6.0.0-beta.1` progress

| # | Step | State |
|---|---|---|
| 1 | Versioning (ADR-010) | ✅ |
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

## Resume here (2026-12-23)

**Finished:** the review of the backend and the simulation with EcoMug and PUMAS, his order of 2026-12-22 (specs
[0113](../specs/0113-backend-behaviour/spec.md) and [0114](../specs/0114-external-muon-tools/spec.md)).

**Next:** his review on localhost, and the answers listed under "Waits for him". The visual design of
the landing was approved on 2027-01-01 ([`design/`](design/README.md), ADR-011); its content is being improved, and
`packages/ui` and `apps/web` are still to be rebuilt with it.

**Largest open point of the science:** the opacity of a target depends on the muons below 1 GeV/c, where the
flux model is extrapolated and EcoMug disagrees (`science/MUOGRAPHY.md`, "Against EcoMug and PUMAS"). Before
an opacity is published, measure a target of known opacity or use measured spectra.

Not now, by his word: the size limit of a station's public card, and the deep audit of the tests.

**Fixed 2026-12-26** (change 118): a creation form sent again reuses its id; coincidence files are read by
their time column and by whose clock timed them; the web has its error pages; two runs of the emulators
share no file. A purged station does not leave membership rows (the purge test of `apps/jobs` checks it).

**Known and open:** an exhausted Firestore quota appears as `outcome-unknown` (the web SDK retries by itself and
does not say why); no limit of device types per person.

## State of the branch (2026-12-22)

On branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`, his order: finish everything agreed for `v6.0.0`, no
production, no pull request. What is built and what waits, row by row:
[`product/plans/v6.0.0.md`](product/plans/v6.0.0.md).

1. **Built, waiting for his review on localhost** (`pnpm --filter @muonhub/web dev:local`, Demo button on
   `/signin`):
   - Science, muography, seismic channel, device types, external data, admin area, notifications
     (specs 0095–0100, 0105).
   - Complete recordings with a space per person (0108), one's own storage service (0109), experiments
     (0110), public minutes (0107), ownership, deletion and transfer (0106).
   - What v5 had and v6 lacked (0094): live window, `/live`, chart options, export, help, privacy, terms.
   - Proofs of concept in `/app/lab` (0102), hidden in production until an admin turns them on.
   - Tools without a screen: the v5 migration (0111), encrypted backup and restore (0112), the dataset
     (`tools/dataset.py`), density inversion and geomagnetic cutoff (`tools/analysis`).
2. **Waits for him:** the words of `/privacy` and `/terms`; D8 (Zenodo, which he does himself), D9 (the two
   instruments); the console steps of [`operations/JOBS.md`](operations/JOBS.md); a real v5 export for the
   migration's dry run. Decided 2026-12-23: deleted recordings that can still be recovered do not count against a
   person's space; only the owner names a public station.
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
   maintainer's encrypted secrets): `ec11t1399` is the display case (main CosmicWatch on `/dev/ttyACM0`,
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

**Decided 2026-12-05:** versioning and release-gated validation (ADR-010); first release
`v6.0.0-beta.1`; public profiles (member names) ship in it; OpenFreeMap for map tiles; betas on
`muonhub-dev` (created by the maintainer that day); the seismic channel and muography parked as
parallel projects; the articles wait for his word. **2026-12-06:** the site's contact address is his Google
account; `main` keeps its history (no rewrite) and receives the merge when `6.0.0` is ready.

## Environment

See [`operations/ENVIRONMENTS.md`](operations/ENVIRONMENTS.md). Development runs on localhost against
the emulators (`infra/firebase/with-emulators.mjs`). Latest session:
[`audit/2026-12-05-SESSION-RECORD.md`](audit/2026-12-05-SESSION-RECORD.md).

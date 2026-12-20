# MuonHub v6 — Roadmap

> Status: approved by the maintainer on 2026-12-05 (ADR-010), replacing the M0–M7 milestone
> roadmap of 2026-10-03. Items marked **Proposed** are not yet approved. Detailed items:
> [`BACKLOG.md`](BACKLOG.md) (their `B-M<n>-NN` identifiers are kept as names).

## Rules of the road

- **Releases, not gated milestones.** v6 advances release by release: `v6.0.0-beta.1`,
  `v6.0.0-beta.2`, … then **`v6.0.0`**, when v6 replaces v5 in production. The work toward each
  release is a milestone on one branch (`<last release>/toward-<next release>`).
- **Plan first.** The complete step plan toward a release is shown to the maintainer in the chat and
  approved before it is built ([`plans/`](plans/)).
- **Production lives normally.** v5 keeps serving `munhub-lab.web.app` with the real detector,
  untouched, until `v6.0.0`.
- **Develop on localhost, review after each large step, publish betas to a temporary link** in the
  Firebase project `muonhub-dev`.
- **A release is done** when CI is green, it is independently reviewed, and the maintainer has
  reviewed it. **Real-hardware validation does not gate a release:** laboratory runs happen whenever
  the laboratory is reachable, and what they find is fixed in a later release.
- **Versions** are git tags on `main`; every other build is named by `git describe` (ADR-010).
- **Nothing lives only in a chat:** every decision and finding is written to this repository (or to
  the git-ignored `private/` when it must not be public).

## Releases

### `v6.0.0-alpha.0.4.3` — Foundation (released 2026-10-04)

Cleanup, the MuonHub name, documentation structure, decisions ADR-004…009, roadmap and backlog
(former milestone M0, plan [`plans/M0-foundation.md`](plans/M0-foundation.md)).

### `v6.0.0-beta.1` — Perfect what exists (in progress)

**Goal:** what was built as M1 and M2 works, looks right and can be used by people on a beta link.

- The agent, contracts v2, corrected physics, simulator, data layer and security rules v2 (built as
  M1, plan [`plans/M1-core-agent.md`](plans/M1-core-agent.md)).
- Accounts, stations, devices, streams and sharing with member names, the stream dashboard, the
  network map, the landing page with the live laboratory detector (built as M2, plan
  [`plans/M2-web-platform.md`](plans/M2-web-platform.md)).
- The remaining public pages (science, about, join, data), polish of everything above on phone and
  computer, accounts enabled in Firebase, versioning (ADR-010), tests that guard real behaviour only.

Step plan: [`plans/v6.0.0-beta.1.md`](plans/v6.0.0-beta.1.md).

### Next betas (each planned in the chat before it starts)

Ordered by what using the beta shows first; the groups below are the candidates.

- **The agent at the laboratory:** install it on the laboratory PC when it is reachable (Tailscale),
  capture the detector's format, run it for long periods next to v5, and measure whether short REST
  requests count toward the Realtime Database connection limit (decides the public live mechanism,
  ADR-005 §6).
- **Science** (backlog M3): comparison between streams and views; coincidences of stacked devices;
  geometry and assemblies; versioned calibration; recipes and views (pure vs filtered); export.
- **Open platform** (backlog M4): Bring Your Own Detector (configuration terminal and a reviewed
  catalogue of device types); operations (encrypted backups, alerts, usage and quota monitor);
  external and open data; offline collection with precise timestamps.

### `v6.0.0` — v6 replaces v5

**Goal:** v5 users and data move to v6, and v6 takes over production (backlog M7). Since
2026-12-19 the branch `v6.0.0-alpha.0.4.3/toward-v6.0.0` builds everything ever agreed for v6 at
once (science, open platform, seismic channel, muography, migration, and the after-6.0 candidates
as proofs of concept): [`plans/v6.0.0.md`](plans/v6.0.0.md).

- v5 → v6 data migration, with a dry run whose counts reconcile with the sources.
- Internationalization (English source; Spanish, Brazilian Portuguese), user manual, DOI.
- The maintainer decides when; until then v5 stays in production.

## Seismic channel and muography (in `v6.0.0` since 2026-12-19)

Parked on 2026-12-05; brought back into `v6.0.0` by the maintainer on 2026-12-19 ("No lei nada
sobre el muografo, que esto es algo que tambien idealmente debemos tener"), as he had first decided
on 2026-11-05. Plans: [`parallel/`](parallel/); scope ledger: [`plans/v6.0.0.md`](plans/v6.0.0.md)
(groups C and D). Without the instruments in hand they close software-only, as approved on
2026-11-06: planted values recovered within an error declared before the run, the physical
validation explicitly outstanding.

## Research articles

The technical article and the data-analysis article are not planned until the maintainer confirms
that the platform is ready.

## After 6.0.0 (6.x)

Other candidates (Proposed): LLM assistance, machine learning, station networks, public API — see
the backlog.

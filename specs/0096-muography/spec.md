# 0096 — Muography: telescope analysis, virtual muograph, agent tracks, maps and validation

- **Status:** in-progress
- **Release:** `v6.0.0` (milestone branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`, group C of
  [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md))
- **Owner:** builder lane `v6.0.0-alpha.0.4.3/096-add-muography` · review: `physicist`,
  `code-reviewer`, `security-reviewer` (rules)
- **Depends on:** ADR-004, ADR-005, ADR-006, ADR-009, spec 0083 (contracts v2, FR13 multichannel),
  spec 0086 (simulator tier 1), spec 0087 (agent), backlog §M6 (B-MU-01…07, physicist review of
  2026-11-06), [`docs/product/parallel/muography.md`](../../docs/product/parallel/muography.md),
  reset record §3.12, §6, A.7.8

## Context

The USFQ laboratory has a muograph of about 20 channels whose output format is unknown. The
maintainer moved muography into `v6.0.0` (2026-11-05, again 2026-12-19) and approved on 2026-11-06 a
software-only close when the hardware is not ready: "idealmente los datos deben comprobarse y no
tener un error demasiado grande" — simulated open-sky and target data whose planted values are
recovered within an error **declared before the run**; the physical validation stays explicitly
outstanding.

This spec is **not** a validated instrument: the geometry (2 stations × (5 X + 5 Y) strips, pitch
5 cm, separation 50 cm), the line format and the timing are assumptions marked `unverified` until a
capture of the real muograph (D9) identifies them. It is not heavy transport simulation either:
EcoMug and PUMAS run offline, only if installed, and are never vendored.

## Functional requirements

- **FR1 — Telescope geometry.** Two or more stations, each with `nx` X strips and `ny` Y strips
  (pitch, strip width), positions along the telescope axis, pointing zenith/azimuth (azimuth from
  geographic north toward east), and a channel map (channel → station, axis, strip). Local ↔ world
  direction conversion.
- **FR2 — Event building.** Time-ordered hits (device-clock microseconds) are grouped into events
  inside a declared event window; adjacent strips form clusters; a station is hit when its X and Y
  are both present within the window. Accepted pattern: every station has exactly one X and one Y
  cluster of size ≤ `maxClusterSize`; position = the leading (largest amplitude) strip. Events with
  more clusters are counted as `ambiguous` (or resolved by straightness with ≥ 3 stations when the
  policy is `bestChi2`), never silently dropped from the counters.
- **FR3 — Tracks.** One X/Y position per station → direction (local and world), strip offsets
  (Δi, Δj) between the first and last station, residual check for middle stations.
- **FR4 — Angular binning.** Bins are the strip offsets (Δi, Δj), (2nx−1)(2ny−1) directions; each bin
  has its acceptance-weighted mean zenith/azimuth and angular spread.
- **FR5 — Acceptance.** Etendue per bin by integration over strip pairs (projected area × solid angle,
  ∫∫ D²/r⁴ dA₁dA₂, reduced exactly to triangle-weighted 2D integrals), optional per-strip efficiency
  products. Known answers: the parallel-rectangle view factor (total over all bins), the small-pixel
  limit, the far limit A₁A₂/D², a Monte Carlo cross-check.
- **FR6 — Open-sky flux model.** Reyna (2006) parametrization of Bugaev et al. (sea level, all zenith
  angles, `I(p,θ) = cos³θ·I_V(p cosθ)`, coefficients c1…c5 quoted from the paper) times the
  Hebbeker–Timmermans (2002) altitude factor `exp(h / (4900 m + 750 m·p/GeV))`; validity limits stated
  (Reyna: 1 GeV < p < 2000 GeV/cosθ; altitude factor fitted for p > 10 GeV, h < 1000 m — used beyond
  as a declared extrapolation with its own normalization uncertainty). Model id and version carried
  by every result.
- **FR7 — Acceptance-folded expected counts** per bin for a live time, and an **open-sky comparison
  statistic**: Poisson deviance with the normalization fitted (and reported), p-value from χ² with
  `nbins − 1` degrees of freedom, per-bin pulls; tolerance declared before data are inspected.
- **FR8 — Transmission** T = (N_t/t_t)/(N_s/t_s) per bin, interval from the conditional binomial
  (Clopper–Pearson on p = N_t/(N_t+N_s), mapped through T = p/(1−p)·t_s/t_t), valid for zero and
  sparse counts; large-count σ_T/T = √(1/N_t + 1/N_s) also reported.
- **FR9 — Exposure estimator**: live time for a declared relative precision of T, and for a
  detectable contrast between two opacities at k σ.
- **FR10 — Opacity.** Versioned table of minimum momentum vs opacity X = ∫ρ ds in standard rock (PDG
  2024 muon table, CSDA range); T_model(X) = bin-weighted ratio of the integral flux above p_min(X)
  to the open-sky flux above the detector threshold; monotone inversion with interval mapping; mean
  density only when a path length is given.
- **FR11 — Accidentals.** Pairwise 2·τc·R₁·R₂ from station singles rates; time-offset estimate
  (station 2 shifted by offsets ≫ τc) with its Poisson error.
- **FR12 — Feasibility study**: per-bin open-sky rates, angular resolution, total rate, accidentals,
  transmission and exposure for a target, ranking of candidate targets by exposure.
- **FR13 — Simulator tier 2 (virtual muograph)**: directions sampled from the flux model, positions
  sampled on the first plane, straight propagation, survival through an optional target with a
  planted opacity map, per-strip efficiencies, crosstalk, noise hits, timestamps in µs, line output in
  the assumed format; ground truth kept apart.
- **FR14 — Device type `muograph-assumed`** (built-in, `unverified`): one line per hit
  `<deviceTimeUs> <channel> <adc>`; contract additions: optional `deviceTimeUs` on `ChannelEvent`,
  canonical quantity `channel`, time source `deviceUs`.
- **FR15 — Agent**: multichannel lines → hits → events → tracks → per-minute angular counts with
  live time; raw lines stay local in SQLite (unchanged raw layer); only hourly angular-count
  documents (complete minutes only) with quality and reconstruction provenance are uploaded.
- **FR16 — Contract, provider, rules**: `MuographyHour` (zod), `putMuographyHour` /
  `listMuographyHours` in the provider interface, memory and Firebase implementations, Firestore
  rules `streams/{id}/muographyHours/{hourId}` (create-only by station writers, read by readers),
  emulator tests written.
- **FR17 — Validation**: `pnpm --filter @muonhub/muography validate` simulates open sky and a target
  with a planted opacity map, recovers transmission and opacity, writes `validation/REPORT.md`; the
  bounds are in `validation/bounds.json`, committed before the first run.
- **FR18 — Offline service** `tools/muography-offline/` (Python): reads exported angular counts,
  regularized least-squares opacity inversion, adapters for EcoMug and PUMAS when installed, licences
  documented, pytest.
- **FR19 — Web `/app/muography`**: hit map per plane, track side views, open-sky rate vs expected,
  transmission and opacity maps with uncertainty, exposure and feasibility calculators; from the
  simulator or from a stream's uploaded hours.

## Non-functional requirements

- `packages/muography` is pure (no I/O), strict TypeScript, numeric known-answer tests for every
  physics function.
- **Free-tier budget (ADR-005):** one Firestore write per muograph stream per hour (24/day), each
  document ≤ ~4 KB (81 bins); reads only when the page opens (≤ 168 documents for 7 days). Raw hits
  never leave the agent machine.
- **Security (ADR-009):** new rules deny by default; create-only, validated keys and sizes; station
  writers create, readers read; no update or delete; negative tests with real client identities.

## Data integrity (ADR-006)

Raw: every serial line is kept by the agent as today. Derived: angular counts per complete minute,
summed per hour, each document carrying the session, the reconstruction version, the geometry hash,
the event window, the coincidence window, the pattern policy, the agent version and the complete
minutes covered. A bin without exposure is absent; a bin with exposure and no track is 0. Synthetic
data is labelled synthetic.

## Acceptance criteria (verifiable)

- [ ] CA1: `pnpm --filter @muonhub/muography test` passes, with known-answer tests named for FR5–FR11.
- [ ] CA2: `pnpm --filter @muonhub/simulator test` passes, including the virtual muograph tests.
- [ ] CA3: `git log -- packages/muography/validation/bounds.json` shows the bounds committed before
  the commit that adds `validation/REPORT.md`; `pnpm --filter @muonhub/muography validate` exits 0
  and every recovered value lies within its declared bound.
- [ ] CA4: `pnpm --filter @muonhub/agent test` passes, including a test where the virtual muograph's
  lines produce an hourly document whose total tracks match the ground truth within Poisson error.
- [ ] CA5: rules emulator tests for `muographyHours` exist (run by the coordinator).
- [ ] CA6: `python -m pytest tools/muography-offline` passes.
- [ ] CA7: `/app/muography` builds and shows the maps from simulator data.
- [ ] CA8: typecheck · lint · test green for every touched package; prettier clean on touched files.

## Validation in practice

Outstanding until the hardware is identified (D9): open-sky run of the real muograph compared with
the acceptance-folded prediction at the declared tolerance; target run with exposure from FR9 and
comparison with an independently characterized target.

## Out of scope

Identification of the real format (capture tool, D9); 3D track display (B-P-06); Spanish strings
(after approval); Geant4/CORSIKA.

## Tasks

- [ ] T1 package `@muonhub/muography` · T2 simulator tier 2 · T3 validation · T4 contracts, provider,
  rules, agent · T5 offline tool · T6 web · T7 docs (`docs/science/MUOGRAPHY.md`, foundation
  section, STATUS) · T8 change note

## Amendment (2026-12-22, independent physics review)

- **FR1, FR5:** a geometry with values that are not finite or two channels on one strip is refused; so is
  the acceptance of three or more stations with gaps.
- **FR7:** without tracks there is no p-value; the normalization is compared with 1 apart from the shape.
- **FR10:** opacity is a value (68.3 %), a lower or an upper limit (one-sided 95 %), inconsistent (3σ) or not
  computable.
- **FR11, FR12:** the estimates of accidentals take the tick of the clock (validation amendment 2).
- **FR15:** no telescope is assumed: it is described in the agent's configuration, and without it a real
  muograph publishes no tracks. Hits printed out of order do not end a session.
- **FR16, FR19:** an hour carries the whole telescope and the residual cut; hours are combined or compared
  only when telescope, reconstruction and settings are equal, and no hour is both sky and target.

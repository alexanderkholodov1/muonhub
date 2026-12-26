# 0095 — Science toolkit: comparison, coincidences, geometry, calibration, recipes and views

- **Status:** in-progress
- **Release:** `v6.0.0` (milestone plan `docs/product/plans/v6.0.0.md`, group B)
- **Owner:** written and implemented by the science builder lane; reviewed by physicist, code,
  silent-failure and security reviewers before the milestone pull request
- **Depends on:** specs 0083 (contracts), 0084 (rules), 0085 (physics corrections), 0086 (simulator),
  0090 (stream dashboard); ADR-004, ADR-005, ADR-006, ADR-009;
  `docs/science/THEORETICAL-FOUNDATION.md` §4–§10

## Context

The maintainer's v6 priority (reset record §3.6–3.7, A.7.2, A.7.3, A.7.9, §2): compare detectors and
views, find coincidences between stacked devices (3–4 CosmicWatch units), normalize fairly across
hardware of different size, manage calibrations from MuonHub, and look at one stream through several
views (pure vs filtered) without ever altering the stored data. Backlog items B-M3-01…08.

It is **not**: surrogate tests (SCI-09, built by the seismic lane in `packages/physics/src/surrogates.ts`;
this toolkit leaves a hook), muography reconstruction (spec 0096), event-level recipes running in the
agent (the materialization contract accepts `producedBy: "agent"`, the agent side is later), 3D
assembly editor (evaluated later), polish (design, translations, light theme: after his approval).

## Facts of the data that shape the design

- **Spectrum:** minute records hold only amplitude mean/min/max; a spectrum is built only from
  event-level amplitudes or the hourly histograms of day summaries (`hours[*].histogram`, edges from
  the device type's `histogramEdges`). Never from minute means (spec 0085).
- **Amplitude threshold on stored data:** applied on read only to hourly histograms, with the
  threshold snapped to a bin edge (the effective threshold goes into the parameter card). On
  minute-level series the step reports `needs-event-data` and the series is not filtered; minutes are
  never dropped by their mean amplitude.
- **Event times in the cloud:** only the live window (`LiveEvent{t, amplitude}`, ms resolution) is
  stored, briefly. Coincidences in the web therefore use: (a) live-window events of the chosen streams
  collected while the page is open, (b) a local event file read in the browser and never uploaded,
  (c) simulator demo data. Software coincidences hold only for devices on the same host (host
  USB-serial latency; different machines need GPS-grade time — B-M3-04c). The window scan never goes
  below the timestamp resolution.

## Functional requirements

### Physics (`packages/physics/src/`, pure, no I/O)

- **FR1 — Alignment (`align.ts`):** two or more per-minute series (counts, live time, live source) to
  common bins of a chosen width: per series and bin ΣN and Σlive; rate = ΣN/Σlive (live-time
  weighting), σ = √ΣN/Σlive; a bin missing a series, or below a minimum coverage, is **absent** for the
  comparison (never zero); a bin containing a nominal-live minute is marked `uncorrected`.
- **FR2 — Normalization (`normalize.ts`):** `rate` (s⁻¹, live-time corrected), `uncorrected`
  (nominal 60 s per minute), `area` (s⁻¹·cm⁻², needs the device's active area), `baseline` (relative
  to the series' own mean over the range, in %); uncertainties propagated from raw counts.
- **FR3 — Comparison statistics (`compare.ts`):** ratio and difference with σ_R/R = √(1/N₁+1/N₂)
  (absent when either count is 0); Pearson and Spearman (tie-averaged ranks) with the
  effective sample size n_eff = n(1−ρ₁ρ₂)/(1+ρ₁ρ₂) (Bretherton et al. 1999, lag-1 autocorrelations)
  and a two-sided p-value from Fisher's z with n_eff; lagged cross-correlation over ±k bins; χ²
  compatibility of the two normalized series within Poisson (global scale fitted, dof = n−1, p from
  the regularized incomplete gamma); Bland–Altman (bias, SD, limits bias ± 1.96·SD); diurnal profile
  (24 hour-of-day bins, UTC or a fixed station offset, rate ± σ from summed counts); rolling
  correlation over a window of w bins.
- **FR4 — Coincidences (`coincidence.ts`):** channels are sorted event-time arrays (ms) with an
  optional per-channel offset. A hit pattern is `{ require: channel[]; anyOf?: {channels, min};
veto?: channel[] }` over ≥ 2 channels; the first required channel is the reference; an event of the
  reference forms a coincidence when every other required channel, at least `min` of `anyOf`, and none
  of `veto` has an event within ±τc (τc = half-window, not the dead time). Counting is reference-based
  pair counting with a sorted two-pointer pass (O(N)). Accidentals: analytic 2·τc·R₁·R₂ for 2-fold
  patterns and, for any pattern, the empirical offset method (shift the non-reference channels by
  offsets ≫ τc and count); net rate = (N_obs − N_acc)/T with σ = √(N_obs + σ_acc²)/T. Window scan
  over a list of τc with plateau detection (first window from which every later net rate agrees with
  the run's weighted mean within 2σ); delay histogram of the nearest partner within ±maxLag, with
  the peak offset (median Δt in the peak) proposed as the channel offset.
- **FR5 — Geometry and acceptance (`geometry.ts`):** flux per cm² (s⁻¹·cm⁻² ± σ); the étendue of a
  pair of rectangular plates in 3D (positions, sizes, tilts about the x axis) by deterministic
  Gauss–Legendre quadrature, isotropic (cm²·sr) and cos²θ-weighted (so the expected true coincidence
  rate is I_v·G_cos²); singles G_cos² of a horizontal plate = A·π/2; expected accidentals
  2·τc·R₁·R₂ from expected singles. Positions in cm; z is height.
- **FR6 — Calibration routines (`calibration-routines.ts`):** they only **propose**: noise threshold
  (from a histogram, reusing `suggestNoiseThreshold`'s valley search), MPV (reusing `fitMpv`), β
  (reusing `fitBarometricBeta`, with per-hour residuals exposed). Each proposal carries parameter
  name, value, unit, uncertainty, origin `automatic`, and provenance. A pure `mergeProposal` never
  changes a `locked` parameter.
- **FR7 — Data quality (`quality.ts`):** dead-time % (from minutes with measured live time),
  coverage, per-bin z-scores against the range's own live-time-weighted mean rate (Poisson σ of each
  bin), rolling mean and σ.
- **FR8 — Parameter card (`card.ts`):** every result of FR1–FR7 can be turned into a
  `ParameterCard { kind, inputs[], parameters, code: { physics version, functions }, createdAt }`;
  the same inputs and parameters reproduce the same numbers. Serializable to JSON and CSV comments.
- **FR9 — Recipes applied on read (`recipe.ts`):** a pure `applyRecipe(input, recipe)` over minute
  records (and, when present, hourly histograms and calibrations) → a derived series with per-bin
  value, σ, flags and a card. Steps (declarative, in order): `calibration` (a version, or the one
  valid at each minute: highest `validFrom ≤ ts`), `amplitudeThreshold`, `deadTime` (on/off),
  `pressure` (on/off; β and P₀ from the calibration or fixed), `timeWindow`, `bin` (width).

### Contracts and provider

- **FR10 — Calibration completed:** parameter origin `default | automatic | manual | imported`
  (renamed from `suggested`, never used in stored data), plus optional per-parameter `routine`
  (provenance string of the routine that proposed it). Validity start (`validFrom`), uncertainty and
  lock already exist.
- **FR11 — Recipes:** `stations/{stationId}/recipes/{recipeId}_v{version}` — station-scoped,
  versioned, append-only; read by station readers, created by station writers (author = me).
- **FR12 — Views:** `streams/{streamId}/views/{viewId}_v{version}` — a named recipe version applied
  to a stream (recipe snapshot embedded, so the view is reproducible on its own); append-only. The
  **raw view** is built in (`RAW_VIEW`), never stored, always listed first.
- **FR13 — Materialization by explicit request:** `streams/{streamId}/derived/{id}` — created only by
  an explicit, labelled request (`label`, `requestedBy`, `producedBy: web | agent`), with provenance
  (view id/version, recipe snapshot, raw range, code version) and the derived points (parallel arrays,
  ≤ 10 080 points; absent bins are absent). Create-only; the owner may delete; raw minutes are never
  touched.
- **FR14 — Provider methods** on both providers: `addRecipe`, `listRecipes(stationId)`, `addView`,
  `listViews(streamId)`, `materializeView`, `listDerived(streamId)`, `deleteDerived`. Rules with
  negative tests (emulator suite, written; run by the coordinator).

### Web (plain, functional; English strings in their own catalogue file)

- **FR15 — `/app/compare`:** choose 2+ streams or views of streams the user can read, a range,
  bin width, normalization, chart kind (overlay, ratio, difference, scatter, Bland–Altman, diurnal,
  rolling correlation); a stats panel (Pearson, Spearman, n_eff, p, lag of max cross-correlation, χ²
  and p, bias and limits); the parameter card; export of the result with its card as CSV, JSON, PNG.
- **FR16 — `/app/coincidences`:** choose a station and ≥ 2 of its streams; the event source (live
  window collected on the page, local file, demo); the hit pattern; window scan chart with
  accidentals and the plateau; delay histogram; net rate ± σ; card and export. A local file's time is
  the one the agent or the v5 bridge wrote before each line, else the column its header names with its
  unit, else the known MuNRa column, else the only column, in ms. A time is never guessed: a file that
  does not say its column or its unit, names several, or whose clock goes back, is refused with the reason, and so are
  files timed by different clocks. Several files timed from zero carry a warning, because each
  detector's own clock starts at its own zero and drifts.
- **FR17 — Station page:** an assembly editor (member positions, tilt) with a 2D side-view SVG and the
  computed acceptance and expected rates per adjacent pair.
- **FR18 — Device page `/app/device?id=`:** device data and a calibration manager: versions,
  proposals from the routines (noise threshold, MPV from the hourly histograms; β from hourly
  points) with accept/edit, lock, validity start; saving appends a new version.
- **FR19 — Stream dashboard:** a view selector (raw and filtered views side by side, new views from
  recipes), a spectrum panel (log-y, merged hourly histograms, MPV fit overlay, interval selector),
  and data-quality stats (dead-time %, coverage, z-score extremes, rolling statistics).
- **FR20 — Navigation:** Compare and Coincidences linked from the account menu.

## Non-functional requirements

- **Free-tier budget (ADR-005):** compare and coincidences read existing minutes and day summaries
  (paged, bounded ranges); recipes/views are small documents; a materialization is one document
  (≤ 1 MiB). No new realtime connections beyond the existing live-window subscription.
- **Security (ADR-009):** new paths deny by default; writes need station write rights; author is the
  signed-in user; documents validated by key and size; local event files never leave the browser.

## Data integrity (ADR-006)

Raw minutes and day summaries are only read. Views are computed on read. A materialization is a
separate, labelled, create-only document with full provenance; it never replaces raw data.
Absent bins stay absent everywhere (alignment, ratio, CSV).

## Acceptance criteria (verifiable)

- [x] CA1: `pnpm --filter @muonhub/physics test` passes, including known-answer tests:
      χ²(3.841, 1) → p = 0.05 ± 1e-3; χ²(18.307, 10) → p = 0.05 ± 1e-3; view factor of two opposed unit
      squares at unit distance 0.19982 ± 1e-3; G → A₁A₂/d² at d ≫ size (± 1 %); 2-fold empirical
      accidentals agree with 2τR₁R₂ within 3σ on independent Poisson channels; ratio σ formula.
- [x] CA2: `validation.test.ts` (B-M3-05) runs the simulator with planted coincidences and recovers
      the true coincidence count within 3σ, the window plateau, and the delay offset within 2 ms; and
      recovers a planted Forbush-like dip depth within 1 percentage point.
- [x] CA3: `applyRecipe` tests: raw view equals stored counts; per-minute calibration selection by
      `validFrom`; absent bins never become 0; threshold step on minutes reports `needs-event-data`.
- [x] CA4: memory-provider tests for recipes, views, materializations (append-only, already-exists).
- [ ] CA5: emulator rules tests written in `packages/data-provider/src/rules-v2/science.emulator.test.ts`.
- [x] CA6: web tests render `/app/compare` and `/app/coincidences` with the memory provider.
- [x] CA7: typecheck · lint · test green for physics, shared, data-provider, web.

## Out of scope

SCI-09 surrogates (seismic lane); muography reconstruction (0096); agent event-level recipes;
3D editor; translations and visual polish.

## Tasks

- [x] T1 spec · [x] T2 physics + tests · [x] T3 validation with simulator · [x] T4 contracts +
      providers + rules · [x] T5 web · [ ] T6 docs (`THEORETICAL-FOUNDATION.md` pointers, change note)

## Amendment (2026-12-22, independent physics review)

- **FR3:** the lag-1 form of n_eff holds only for a pure AR(1); n_eff now sums the products of the
  autocorrelations of both series. Under 10 effective pairs no p-value is given. Zero counts and results
  that cannot be computed are told apart.
- **FR4:** the background of n-fold coincidences takes the resolution of the clocks, the time when all
  channels were live, and the coincidences of partial groups.
- A derived series states what was not corrected and which cells were left out.
- **FR4:** a window scan gives no plateau when the channels show shared short pauses (`sharedPauses`).

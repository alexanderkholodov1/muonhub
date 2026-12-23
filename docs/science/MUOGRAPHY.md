# Muography — scientific basis

How MuonHub turns a muograph's hits into transmission and opacity, what each step assumes, and what
has and has not been validated. Specification: [`specs/0096-muography/spec.md`](../../specs/0096-muography/spec.md).
Code: `packages/muography` (pure), `apps/agent/src/muography/` (reconstruction on the station),
`apps/web/src/features/muography/` (views). Status: **software-only**; physical validation is
outstanding.

## What is assumed

The USFQ muograph's real output has not been identified yet. Until it is, MuonHub uses the device
type `muograph-assumed`, every field marked unverified:

- one line per hit: device time (µs, 32-bit counter), channel, amplitude;
- two stations of 5 X + 5 Y strips, 5 cm pitch, 50 cm apart (the planned geometry);
- live time nominal, 60 s per complete minute (the muograph's dead time is unknown).

When the real instrument is read, these assumptions are replaced and the results recomputed; the
hour documents carry the geometry hash and the reconstruction version so old and new are never
mixed.

A real muograph publishes tracks only when its telescope is described in the agent's configuration
(`muography`: strips, spacing, station positions, where it points, and which channel reads which
strip). There is no default: a wrong tilt gives a wrong opacity. Until then its hits are recorded and
the agent says what is missing. Every hour document states that whole telescope, so its acceptance
can be computed again; hours are added or compared only when the telescope, the reconstruction and
its settings are the same, and an hour cannot be both open sky and target.

## From hits to tracks (spec FR1–FR4)

1. Hits closer than the coincidence window τc (1 µs by default) form an event.
2. Hits of one plane (station and axis) form clusters; a cluster wider than `maxClusterSize` strips,
   or a plane with more than one cluster, makes the event `wideCluster` or `ambiguous`. A station
   with no X or no Y hit makes it `incomplete`. These are counted, never silently dropped.
3. A track is one X/Y position per station (the leading strip); its direction bin is the strip
   offset (Δi, Δj) between the first and last station, (2nx−1)(2ny−1) bins in all.
4. Only complete minutes are kept (ADR-006); the agent uploads one document per stream, session and
   UTC hour with tracks per bin, live time, quality counters and provenance. Raw hits stay on the
   station.
5. A silence of more than 10 s ends a minute; a shorter one counts as live time. Near the horizon a
   telescope sees about one event per second, so a shorter limit would discard good minutes. A
   detector that stops for a few seconds therefore lowers the rate unnoticed. The limit holds down to about
  0.7 events per second: at 0.5 per second, minutes with a long natural silence are discarded and the
  rate of those that remain is too high.

## Expected open-sky counts (FR5–FR7)

- **Acceptance:** the étendue of each bin is integrated over strip pairs (projected area × solid
  angle). Known answers: the total equals the closed-form view factor of two parallel rectangles to
  1e−15; the small-pixel and far limits.
- **Flux model:** Reyna (2006) parametrization of Bugaev et al., `I(p, θ) = cos³θ · I_V(p cos θ)`,
  times the Hebbeker–Timmermans (2002) altitude factor `exp(h / (4900 m + 750 m · p/GeV))`. That
  factor was fitted for p > 10 GeV and h < 1000 m; at 2400 m it is a **declared extrapolation** with a
  20 % normalization uncertainty. The parametrization is for a flat Earth and degrades beyond about 80°
  from the vertical: near the horizon, compare only runs of the same directions.
- **Comparison:** expected counts per bin = model rate × live time; Poisson deviance with the
  normalization fitted and reported, p-value from χ² with nbins − 1 degrees of freedom, and per-bin
  pulls. The p-value is about the shape only: a detector that counts a tenth of what it should has a
  good one. The normalization is compared separately, against its counting error and the model's 20 %.
  Without tracks there is no p-value.
- The acceptance of three or more stations with gaps between strips is not modelled, and is refused.

## Transmission and opacity (FR8–FR10)

- **Transmission** of a bin: T = (N_t / t_t) / (N_s / t_s), target over open sky. Its interval comes
  from the conditional binomial: Clopper–Pearson on p = N_t / (N_t + N_s), mapped through
  T = p / (1 − p) · t_s / t_t. It is exact for zero and few counts; the large-count error
  √(1/N_t + 1/N_s) is reported beside it.
- **Opacity** X = ∫ρ ds (g/cm², standard-rock equivalent): the minimum momentum to cross X comes from
  the PDG 2024 standard-rock CSDA range table; the model transmission is the bin-weighted ratio of the
  integral flux above that momentum to the open-sky flux above the detector's own threshold. It is
  inverted monotonically and the interval of T is mapped to an interval of X. A mean density needs a
  path length, which MuonHub does not assume.
- The result says what the data allow: a value with its 68.3 % interval; only a **lower limit** (no track
  came through); only an **upper limit** (as many tracks as under the open sky, within the errors);
  **inconsistent** (more tracks than under the open sky at 3σ, which no opacity explains; the same sky
  seen twice gives it in under 0.14 % of the directions); or **not computable** (no tracks, too few to
  bound anything, or a direction below the horizon). An edge of the search is never shown as a number.
- **Limits are one-sided at 95 % confidence.** The upper limit of one direction uses CLs (Read 2002), so an
  upward fluctuation of the target's run never gives "at most 0 g/cm²"; that of a region uses the
  likelihood with the opacity kept ≥ 0.
- Accidental tracks are in both counts and are not subtracted: they make a thick target look more
  transparent. Their share of each run is stated beside the result.
- **The interval of an opacity counts tracks only; the flux model adds an error that is larger.** The open
  sky includes muons below 1 GeV/c, where the model is extrapolated. See "Against EcoMug and PUMAS".

## Accidentals and feasibility (FR11–FR12)

- Accidental tracks are measured by shifting one station in time by offsets much larger than τc and
  counting the tracks that still form. In the validation's heavy-noise run they were 80.3 ± 3.2; the
  pairwise formula 2·τc·R₁·R₂ predicted 161.5, about twice as many, because station singles are then
  themselves random X·Y coincidences. The per-plane estimate Σᵢ Rᵢ Πⱼ≠ᵢ (1 − e^(−Rⱼτc)) over the four
  planes predicted 93.3 and is the one asserted (amendment 1, committed before run 2).
- **The clock widens the window.** The assumed format prints whole microseconds, so a window of 1 µs
  accepts hits in the same or the next microsecond. The estimate takes the clock's tick δ: with
  m = ⌊τc/δ⌋, R = [Πⱼ(1 − e^(−Rⱼ(m+1)δ)) − Πⱼ(1 − e^(−Rⱼmδ))]/δ, up to 3.75 times the continuous
  formula for four planes. In the validation: 37.8 ± 2.2 measured, 43.0 predicted (amendment 2).
- At high noise the estimate is slightly high, by a fraction of about the total rate of hits × the window.
- The simulator plants only muons that cross the front plane inside the cone towards the rear one, so its
  rates of a single station, and the accidentals that come from them, are lower than a real detector's.
- The feasibility calculator gives, per direction, the open-sky rate, the transmission of a target
  and the live time needed for a chosen relative precision on T. It takes the open sky as perfectly
  known, and its accidentals come from muons only, without detector noise: both make it optimistic.

## Density inside a target (offline, B-MU-06)

[`tools/analysis/invert.py`](../../tools/analysis/invert.py) turns opacities along many lines into a
density per voxel. Few directions never give a unique answer, so the prior is stated by whoever runs it
(mean, spread, correlation length) and every voxel comes with an uncertainty and a `resolution`: near 0,
the value is the prior and not a measurement. From one point only, the depth of a cavity cannot be known.
In the planted test (three sides, 2 % opacities) the cavity is found and the errors match the declared
uncertainty on average over the voxels; the cavity itself is drawn towards the prior (1.2 for a true 1.0
g/cm³). All the matter a line crosses must lie inside the grid, or it is assigned to the voxels. It assumes independent Gaussian errors of the opacity; it does not treat scattering or the
error of the flux model, and it has not been used on real data.

## Against EcoMug and PUMAS (spec 0114, B-MU-06)

Two published tools, run outside this repository, with the bounds committed before the first run. Every
number: [`REPORT.md`](../../packages/muography/validation/external/REPORT.md).

- **Matter: agrees.** The range table and PUMAS 1.2.3 differ by at most 0.3 % from 0.3 GeV to 1 TeV. Giving
  each muon random losses instead of the mean loss changes the flux that crosses 100 to 10 000 g/cm² by at
  most 0.7 %. Scattering and decay were off.
- **Sky: does not agree.** Ten of the 19 comparisons with EcoMug 3.0 are outside their bound. Near the
  vertical EcoMug has 2.5 times more muons at 0.3 GeV/c, where our model is extrapolated, and 14 to 30 %
  fewer from 2 to 100 GeV/c. Above 1 GeV/c the shares by angle and by momentum are within their bounds.
- **What it means:** if the sky were EcoMug's, our opacities between 300 and 3000 g/cm² would be too high by
  24 to 76 % near the vertical, 28 to 106 % at 60° and 35 to 139 % at 75°, with 10 g/cm² in front of the
  detector; more for thinner targets. EcoMug is a fit to measured data; ours is extrapolated below
  1 GeV/c, so there EcoMug is the better founded. Neither was measured at the site: this is the size of
  what is not known, not a correction, and the model was not changed.
- **What reduces it:** matter in front of the detector (500 g/cm² brings it to 11–15 % near the vertical, but
  only to 16–41 % at 60° and 26–84 % at 75°), a target of known opacity measured with the same telescope,
  or measured spectra below 1 GeV/c at the site's altitude.
- **Not checked:** the altitude factor (both fluxes are at sea level), and directions beyond 80°.

## Validation (FR17)

Software-only, against the virtual muograph (`packages/simulator`), with the bounds committed before
the first run (`packages/muography/validation/bounds.json`). The latest run
([`REPORT.md`](../../packages/muography/validation/REPORT.md)) met every asserted bound: open-sky
normalization 0.9991 ± 0.0019; tracks matched to planted muons 99.99 %; opacity inside a planted
600 g/cm² block 589.8 [575.5, 604.0]; outside (200 g/cm²) 186.2 [166.7, 204.2].

**This is self-consistency, not a measurement:** the simulator and the analysis share the flux model
and the range table, so agreement shows the pipeline recovers what it was given. Physical validation
needs the real muograph: open-sky counts against the folded model, then the transmission of an
independently characterized target to the declared precision.

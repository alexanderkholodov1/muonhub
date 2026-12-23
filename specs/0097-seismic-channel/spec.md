# 0097 — Seismic channel

- **Status:** in-progress
- **Release:** `v6.0.0` (milestone branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** written and implemented by the seismic builder lane (branch
  `v6.0.0-alpha.0.4.3/097-add-seismic`); reviewed by the physicist, code and silent-failure reviewers
- **Depends on:** spec 0083 (contracts v2, `SampleBlock` FR13, time provenance), 0084 (rules), 0086
  (simulator), 0087 (agent), 0090 (stream dashboard); ADR-005, ADR-006, ADR-009;
  `docs/science/THEORETICAL-FOUNDATION.md` §10; backlog M5 (B-SE-01…07) and the physicist's honesty
  protocol of 2026-11-06; plan `docs/product/plans/v6.0.0.md` group D and SCI-09.

## Context

The laboratory has a seismic sensor beside the CosmicWatch. The maintainer asked (2026-10-02, §3.11)
to connect it and test for a correlation with the particle rate, "exploratory, scientifically honest",
and (2026-11-05, 2026-12-19) to build it into v6.0.0. CREDO (Homola et al., 2023) reports only a
global, ~15-day-lag association that is not established. The sensor's output format is unknown: the
device type is built against a declared, **unverified** assumed format plus a virtual seismometer;
identification from real output happens later with the capture tool (plan D9).

This is **not** earthquake prediction and never says so; a positive correlation is never a pass
condition. A local association is exploratory and may be instrumental.

## Functional requirements

- **FR1 — Sampled device type (B-SE-01):** built-in device type `seismometer-generic` (status
  `builtin`, every mapping `unverified`): 3 channels (Z, N, E) at a declared 100 samples/s, integer
  counts, time from a device millisecond counter (32-bit rollover). Assumed line format:
  `<deviceMs> <z> <n> <e>` (whitespace separated integers, CRLF, 115 200 baud, `#` comment lines).
  The device type carries a `sampling` block (rate, channels, components, unit `count`).
- **FR2 — Feature recipe `seismic-minute-features` v1 (B-SE-02):** pure functions in
  `packages/seismic` compute, per channel and complete minute: sample count, mean, demeaned RMS, peak
  (max |x − mean|), minimum and maximum, band-limited RMS (band-pass 1–10 Hz: a 2nd-order Butterworth
  high-pass at 1 Hz cascaded with a 2nd-order Butterworth low-pass at 10 Hz, RBJ biquads, bilinear
  transform at the declared rate), and STA/LTA trigger count (characteristic function y² of the
  band-passed signal; STA 1 s, LTA 30 s, moving windows; trigger on ratio ≥ 4, off when < 1.5; an
  event is closed after at most 120 s and marked truncated). Units are **counts** (the sensor
  response is unknown; never m/s).
- **FR3 — Reproducibility rules (recipe v1):**
  - *Segment:* a maximal run of samples of one channel whose consecutive times differ by
    ≤ 1.5 sample periods. A larger difference is a gap; segments are separated by gaps and by
    session boundaries.
  - *Filter and STA/LTA state* run continuously inside a segment and are reset at each segment start.
  - *Warm-up:* the first `ltaS + settleS` (30 s + 10 s) of every segment produce no triggers and no
    band-limited RMS; a minute that overlaps warm-up carries `warmup: true` and has **no**
    `bandRms` and **no** `triggers` (absent, never 0).
  - *Complete minute:* a UTC minute `[m, m + 60 s)` in which the channel has `round(60·rate) ± 1`
    samples, all inside one segment. Any other minute is discarded with a reason (`partial`, `gap`,
    `rate`), and every gap interval is recorded with its cause; nothing becomes 0.
  - *Event attribution:* an event belongs to the minute of its onset and to its channel.
  - *Tolerances* for recomputing cloud features from local samples: integers exact; floating
    features within a relative 1e-9 (absolute 1e-9 near 0); recomputation starts at the segment start.
- **FR4 — Event catalogue:** each event has onset time, channel, end, duration, band-passed peak,
  maximum STA/LTA ratio, truncated flag, recipe id/version, session id.
- **FR5 — Time alignment (B-SE-03):** sample times are mapped from the device counter through the
  session anchor; corrected time = host time − `offsetMs` of the session's time provenance. Seismic
  and particle-rate minutes are joined by minute start; each joined row carries an alignment
  uncertainty from both provenances (`none` source → flagged uncertain); a missing side stays
  missing.
- **FR6 — Systematics channel (B-SE-04):** particle-rate minutes are flagged when, in the aligned
  seismic minute, band-limited RMS exceeds a threshold, an event onset occurs, or a tilt proxy (shift
  of a horizontal channel's minute mean from its median over the range) exceeds a threshold; flags
  name their reason and thresholds. Flags never alter the data (ADR-006).
- **FR7 — Exploratory correlation protocol (B-SE-05):**
  - A **pre-registration** object (observables, span, aggregation, lag range, nuisance model,
    missing-data policy, statistic, null model, trial family, α) is frozen by SHA-256 of its
    canonical JSON before results are computed. The run refuses an object whose hash differs.
    It is stored with the time of the server before the data are read (spec 0115).
    The default pre-registration is committed in `packages/seismic/src/protocol/preregistrations.ts`
    and a test pins its hash.
  - Particle rates are live-time corrected where the record allows; pressure, temperature and an
    optional NMDB reference are covariates (OLS with standard errors, residual checks; the NMDB
    reference has a different response — not an exact subtraction); missing covariates are listed
    as limitations.
  - Null: autocorrelation-preserving surrogates of the seismic series (phase-randomized, or
    circular block bootstrap with a stated block length) that break the cross-association.
  - Trial correction: the family-wise p-value uses the maximum |statistic| over the whole
    pre-registered family (features × lags × windows) in each surrogate; the family size is reported.
  - The result carries the frozen protocol, its hash, the null distribution and an honesty notice.
- **FR8 — Surrogates (SCI-09):** `@muonhub/physics` exports phase-randomized surrogates (exact
  amplitude spectrum, any length, via FFT with Bluestein), circular block bootstrap with block-length
  rules, and a generic surrogate test; all with a seedable RNG.
- **FR9 — FDSN adapter (B-SE-06):** builders for FDSN `dataselect` and `station` query URLs; a
  miniSEED 2 decoder (fixed header, blockettes 1000/1001, encodings int16, int32, float32, float64,
  Steim-1, Steim-2); a StationXML reader of the essentials (network, station, location, channel,
  coordinates, sample rate, sensitivity). No network in code paths run by tests; licences and
  attribution documented.
- **FR10 — Virtual seismometer (SE-08):** the simulator produces 3-channel samples at ~100 Hz with
  white noise, a microseism (≈ 0.2 Hz), planted events (decaying 5 Hz bursts), gaps and an optional
  tilt step, renders them in the assumed line format, and returns the ground truth.
- **FR11 — Agent sampled ingest (B-SE-02):** `apps/agent/src/sampled/` parses the lines, keeps raw
  samples only in a local SQLite database with retention (default 30 days), computes features and
  events for complete minutes, and uploads them through a durable outbox (write-once, retry,
  park). The command `muonhub-agent sampled` runs it with a serial or virtual source.
- **FR12 — Cloud contracts:** `SampledMinuteRecord` and `SeismicEvent` (zod, `packages/shared`),
  provider methods `writeSampledMinutes`, `readSampledMinutes`, `writeSeismicEvents`,
  `readSeismicEvents` (memory and Firebase), RTDB paths `sampledMinutes/{streamId}/{ts}` and
  `seismicEvents/{streamId}/{key}`, write-once, same access as `minutes`.
- **FR13 — Web (B-SE-07):** the stream dashboard shows a sampled-stream mode (feature charts,
  catalogue table, coverage); `/app/seismic?particle=…&seismic=…` aligns the two streams, shows the
  systematics flags, and runs the committed protocol showing the frozen object, its hash, the result,
  the null distribution and the honesty notice. Linked from the app navigation.

## Non-functional requirements

- `packages/seismic` and `surrogates.ts` are pure (no I/O), strict TypeScript, coverage ≥ 80 %.
- Tests are deterministic (seeded RNG) and never touch the network.
- **Free-tier budget (ADR-005):** raw samples (3 × 100/s ≈ 26 M samples/day) never leave the
  agent. One sampled minute ≈ 0.5 kB → ≈ 0.7 MB/day per seismic stream in RTDB; events are sparse.
  The web reads at most 72 h per load (≈ 2 MB).
- **Security (ADR-009):** new RTDB paths deny by default, are write-once, validate every top-level
  field, and use the `minutes` access expression; emulator rules tests are written (run by the
  coordinator).

## Data integrity (ADR-006)

Raw samples are immutable in the agent's database (no UPDATE; deletion only by the declared
retention). Features and events are derived and carry the recipe id and version and the session
id; they are computed for complete minutes only; warm-up and gaps are absences, never zeros. The
correlation result is a derived analysis carrying its frozen protocol and hash.

## Design / approach

- `packages/physics/src/surrogates.ts` (+ tests), exported from the physics index.
- `packages/seismic/` (new): `biquad.ts`, `features.ts`, `sta-lta.ts`, `segments.ts`, `recipe.ts`,
  `alignment.ts`, `systematics.ts`, `regression.ts`, `protocol/` (`sha256.ts`, `canonical.ts`,
  `preregistration.ts`, `correlation.ts`, `preregistrations.ts`), `fdsn/` (`query.ts`,
  `miniseed.ts`, `steim.ts`, `stationxml.ts`, fixtures under `fdsn/fixtures/`).
- `packages/shared/src/v2/sampled.ts` (new) and one-line hunks in `device-type.ts`, `index.ts`,
  `device-types/builtin.ts`.
- `packages/simulator/src/seismometer/` (new).
- `apps/agent/src/sampled/` (new), one subcommand hunk in `cli.ts`.
- `packages/data-provider/src/v2/sampled-*.ts` (new) and small hunks in `interface.ts`,
  `memory-provider.ts`, `firebase-provider.ts`; `infra/firebase/database.rules.json` (two new keys).
- `apps/web/src/features/seismic/` (new), `apps/web/src/app/app/seismic/page.tsx`, small hunks in the
  stream dashboard and the navigation.

## Acceptance criteria (verifiable)

- [ ] CA1: `surrogates.test.ts`: a phase surrogate's periodogram equals the original's within 1e-9
      (relative) and its mean is identical, for an even and an odd (prime) length.
- [ ] CA2: on 200 AR(1) pairs (φ = 0.9) without cross-association, the naive Pearson test's false
      positive rate at α = 0.05 exceeds 0.15, while the surrogate test's stays within the binomial
      99 % bound around 0.05; an injected lagged signal is recovered at its lag.
- [ ] CA3: `features.test.ts`: RMS, peak and mean of a known sine and of constant input match the
      closed forms; the band-pass gain at 5 Hz is 1 ± 0.05 and at 0.1 Hz and 40 Hz below 0.05.
- [ ] CA4: STA/LTA detects every planted event of a simulated record with onset within 0.5 s and no
      trigger in warm-up; a minute overlapping warm-up has no `bandRms` and no `triggers`.
- [ ] CA5: a minute with a gap, or with ±2 samples, is discarded with its reason; recomputing a
      segment from its start reproduces the stored features within the declared tolerance.
- [ ] CA6: the committed pre-registration's hash is pinned by a test; running with an altered object
      throws; SHA-256 passes the "abc" and empty-string vectors.
- [ ] CA7: the covariate regression recovers planted pressure and temperature coefficients within
      3 standard errors.
- [ ] CA8: miniSEED fixtures decode with the last sample equal to the frame's Xn (Steim) and the
      header fields expected; StationXML fixture yields coordinates, rate and sensitivity.
- [ ] CA9: the virtual seismometer's ground-truth events are found by the agent's ingest.
- [ ] CA10: the agent stores samples locally, emits one sampled minute per complete minute and no
      minute for partial ones, and uploads through the outbox (memory provider test).
- [ ] CA11: RTDB rules tests for the new paths exist (write-once, viewer read, stranger denied,
      anonymous denied).
- [ ] CA12: `/app/seismic` renders the frozen protocol hash, the result and the honesty notice
      (component test); `rg -i "predict" apps/web/src/features/seismic packages/seismic/src` finds
      only negations.
- [ ] CA13: typecheck · lint · test green for every touched package.

## Validation in practice

The real sensor beside the CosmicWatch for 72 hours (backlog M5): cloud features recomputed from
the local samples with recipe v1 within the tolerance; every missing interval explained. The
correlation protocol is frozen before any real result is inspected. Not done in this branch: the
sensor's output format is unknown (D9).

## Out of scope

Identification of the real sensor (capture tool, D9); instrument response removal (needs the
response); ObsPy/offline processing; miniSEED 3; the comparison toolkit itself (spec 0095 — it
consumes the aligned series this spec exposes); translations and polish.

## Tasks

- [ ] T1: surrogates + seismic package with tests
- [ ] T2: FDSN adapter with fixtures
- [ ] T3: virtual seismometer
- [ ] T4: device type, contracts, provider, rules, agent ingest
- [ ] T5: web
- [ ] T6: documentation (`docs/science/THEORETICAL-FOUNDATION.md` seismic note, architecture,
      `docs/product/parallel/seismic-channel.md`) and change note

## Amendment (2026-12-22, independent physics review)

- **FR5:** a counter that steps back or prints an impossible value never moves the times of what follows;
  two impossible lines in a row end the session.
- **FR6:** thresholds are per channel; a channel without signal says so.
- **FR7:** the default protocol is `EXPLORATORY_TEMPLATE_V2`: Spearman, time as a covariate, and the phase
  null. Measured false positives: about 5 %, also with a shared straight drift or daily cycle; but 7–41 %
  with 3σ steps at different times in the two series and 14 % with random walks, so the result names a step
  or a curved drift as a limitation. Protocols name the
  streams they were written for; a covariate absent, constant or present in under 75 % of the minutes is
  left out and stated.
- **FR11:** a counter that falls behind the host's clock is given 30 s to catch up (a slow read). If it was a
  pause of the device, the minutes stored in those 30 s are placed early by the length of the pause. A
  rate that differs from the declared one is said after five minutes, not only at the end.
- **FR8:** joint surrogates keep the dependence between series.

## Amendment (2026-12-23, review of the ingest)

- **FR11:** uploads run beside the reading and never hold it: samples not read in time would be lost. An order
  to stop (SIGTERM, Ctrl+C) ends the session as `stop` and gives the last upload 5 s. A session that a crash
  left open is closed at the next start (`powerLoss` or `unknown`), at its last sample, and its unstored minutes
  are counted as discarded. While the account's session is not known to be good, nothing is sent or set aside.
  An unreadable record is set aside alone; a session still uploading does not hold the end of the others.
  A detector whose data end without an order to stop was unplugged: the session ends as `usbLoss` and the command
  fails, so that a service starts it again. What was recorded for another stream, or before binding, is never
  sent to the bound one: it stays on the machine and the start says how much there is.

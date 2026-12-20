# 0096 — progress (resume point)

Branch `v6.0.0-alpha.0.4.3/096-add-muography`, worktree `Fauns/muonhub-v6-muography`. Work stopped
on the maintainer's order (2026-12-19) after the agent lane; everything committed is green.
Read first: the brief items in `spec.md` (FR1–FR19), `docs/product/BACKLOG.md` §M6,
`docs/product/parallel/muography.md`, reset record §3.12, §6, A.7.8.

## Done (commits)

| Commit | What |
|---|---|
| 14379f9 | Spec `specs/0096-muography/spec.md` |
| e820b96 | `packages/muography` (pure): geometry/frames, stats (incomplete beta/gamma, Clopper–Pearson, Garwood, χ²), flux (Reyna 2006 + Hebbeker–Timmermans altitude), opacity (PDG 2024 standard-rock CSDA table), acceptance (strip-pair triangle-weight quadrature), open-sky fold + deviance comparison, transmission/opacity inversion/exposure, event building + tracks, accidentals, feasibility, hit-level Monte Carlo |
| 639e387 | Simulator tier 2: `packages/simulator/src/muograph.ts` (virtual muograph, assumed line format, 32-bit µs clock, LineSource) |
| 587b6b2 | `validation/bounds.json` — error bounds declared BEFORE the first run |
| 4da0bdb | Validation run 1 report `validation/REPORT-run1.md`: 11/12 bounds met, pairwise accidental bound FAILED |
| c89a7ae | Bounds amendment 1 (declared after run 1, before run 2): per-plane stream accidental estimate; pairwise bound kept, reported, not asserted |
| d21043b | Validation run 2 `validation/REPORT.md`: every asserted bound met |
| b266083 | Contracts: `MuographyHour` (`packages/shared/src/v2/muography.ts`), `ChannelEvent.deviceTimeUs`, quantity `channel`, time source `deviceUs`, `MUOGRAPH_ASSUMED` + `isMultichannelHitType`; provider `putMuographyHour`/`listMuographyHours` (interface, memory, Firebase); Firestore rules `streams/{id}/muographyHours/{hourStart_sessionId}` + `deviceUs` in device-type rules; emulator test `packages/data-provider/src/rules-v2/muography.emulator.test.ts` (written, NOT run) |
| e940dba | Milestone branch merged in |
| 2f8aca6 | Agent lane `apps/agent/src/muography/` (hit parser, device clock unwrap, minute→hour accumulator with time-offset counts, SQLite outbox `muography.db`, `attach.ts`), wired in `runtime.ts`; classifier rollover for `deviceUs`; virtual source preset `muograph` |

## Validation results (run 2, software only, self-consistency)

Setup: planned geometry (2 × (5+5) strips, pitch 5 cm, lever arm 50 cm — assumed), pointing zenith
60°, azimuth 90°, 2400 m, strip efficiency 0.95, crosstalk 0.05, 10 d open sky + 10 d target, block
target 600 g/cm² inside |tan| ≤ 0.2, 200 g/cm² outside.
- Open sky: deviance p = 0.033 (bound ≥ 0.01); normalization 0.9991 ± 0.0019 (bound ±0.03, 3σ).
- Tracks: 99.99 % matched to a planted muon (≥ 0.99), 100 % in the planted bin (≥ 0.99).
- Transmission coverage: 68 % → 0.622 (bound [0.55, 0.85]); 95 % → 0.919 (≥ 0.88); mean ratio
  1.0025 ± 0.0027 (≤ 0.02).
- Opacity: inside 589.8 [575.5, 604.0] vs 600 (rel. 1.7 %, bound 10 % and 3σ); outside 186.2
  [166.7, 204.2] vs 200 (rel. 6.9 %).
- Coverage over 8 seeds: 8/8 (bound ≥ 4; 8/8 has p ≈ 5 % → the region interval may be slightly
  conservative — worth a look), mean pull −0.18.
- Accidentals: time-offset 80.3 ± 3.2 vs pairwise 2τR₁R₂ 161.5 → FAILED in run 1 (kept in the
  report, not asserted). Cause: in a noise-dominated run the station singles are themselves random
  X·Y coincidences; the correct 4-stream form gives 4τ³R⁴, half of 2τ(2τR²)². Per-plane estimate
  93.3 → met the amended bound. Pairwise holds for genuine (muon) station hits.

## Decisions and why
- Bins = strip offsets (Δi, Δj) between rear and front station (81 bins): matches the geometry.
- Acceptance reduced exactly to triangle-weighted 2D integrals; total equals the parallel-rectangle
  view factor (Howell C-11) to 1e-15.
- Flux: Reyna 2006 coefficients copied from the paper (arXiv:hep-ph/0604145); altitude factor of
  Hebbeker–Timmermans (fitted for p > 10 GeV, h < 1000 m) used as a declared extrapolation,
  normalization uncertainty 20 % reported separately. Sea-level vertical >1 GeV gives 70 m⁻²s⁻¹sr⁻¹
  (PDG value). Sub-GeV spectrum is extrapolated: thin targets (T ≈ 0.93 at 600 g/cm², 60°) depend
  on it — a physicist should review.
- Transmission interval: conditional binomial Clopper–Pearson (exact, handles zero counts), not
  Feldman–Cousins.
- Opacity: first-order CSDA, standard-rock equivalent, bin-weighted model transmission, monotone
  inversion; regional ML with −2ΔlnL = 1.
- MC lives in `packages/muography` (simulator depends on muography; no cycle); validation is
  self-consistency (shared model), physical validation outstanding.
- Agent: raw lines unchanged in the raw layer; the existing minute pipeline counts hit lines; the
  muography lane uploads one create-only document per stream/session/hour (24 writes/day). Live
  time nominal (dead time unknown). Complete minutes only; a silence > 10 s discards the minutes it
  touches. `MUOGRAPH_ASSUMED` is NOT in `BUILTIN_DEVICE_TYPES` (runtime accepts it explicitly).
- Session id for a raw line is read after the chunk is classified (microtask) — a session change
  inside one chunk could misattribute lines of that chunk (rare; noted).

## Pitfalls found
- Python text writes on Windows produce CRLF: write with `newline='\n'`.
- `pnpm` may pick Node 22: prefix `export PATH="/c/Program Files/nodejs:$PATH"`.
- Packages must be built before typechecking dependents (`npx turbo run build --filter=@muonhub/agent^...`).
- Keep tests well under 5 s (the heavy-noise accidental test was cut to 3 s of data).

## Remaining from the brief (not started)
1. `tools/muography-offline/` (Python; numpy 2.2, scipy 1.18, pytest 9 available): read exported
   hour JSON, regularized least-squares opacity inversion (Tikhonov over the bin grid,
   `scipy.optimize.least_squares`), EcoMug/PUMAS adapters if installed (licences to verify:
   github.com/dr4kan/EcoMug — unverified; github.com/niess/pumas — LGPLv3 per the backlog), README,
   pytest.
2. ~~Web `/app/muography`~~ **done 2026-12-20** on the milestone branch: `apps/web/src/features/muography/`
   (`compute.ts` pure: hours → exposure, virtual muograph → reconstructed exposure, open-sky
   comparison, transmission and opacity per bin, feasibility; `MuographyPage.tsx`; tests including
   the planted 600 g/cm² recovered from 30 min runs). Strings in `i18n/en-muography.ts`; link in the
   account menu. Never opened in a browser yet; polish after his approval. Site altitude is fixed at
   2400 m (USFQ) for the model; a station altitude field would replace it.
3. Docs: `docs/science/MUOGRAPHY.md`, a section in `THEORETICAL-FOUNDATION.md` (physicist review),
   `docs/architecture/DATA-MODEL.md` (muographyHours), STATUS (change note
   `changes/096-add-muography.md` is written).
4. Reviews: physicist, security (rules), code.
5. ~~Coordinator: run the emulator rules test~~ done 2026-12-20: data-provider emulator suites 427/427.

## Verify
```bash
export PATH="/c/Program Files/nodejs:$PATH"
npx turbo run build --output-logs=errors-only
for p in muography simulator shared data-provider agent; do npx turbo run typecheck lint test --filter=@muonhub/$p; done
pnpm --filter @muonhub/muography validate   # ~95 s, rewrites validation/REPORT.md
```

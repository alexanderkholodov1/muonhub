# 0096 — progress (resume point)

Branch `v6.0.0-alpha.0.4.3/096-add-muography`, worktree `Fauns/muonhub-v6-muography`.

## Done
- Spec (`spec.md`).
- `packages/muography`: geometry, stats (incomplete beta/gamma, Clopper–Pearson, Garwood), flux
  (Reyna 2006 + Hebbeker–Timmermans altitude, verified against the papers), opacity (PDG 2024
  standard-rock CSDA table), acceptance (view-factor exact), expected/open-sky comparison,
  transmission/opacity/exposure, events/tracks, accidentals (pairwise, per-plane streams, time
  offsets), feasibility, hit-level Monte Carlo. Tests green, coverage > 90 %.
- Simulator tier 2: `packages/simulator/src/muograph.ts` (+ test).
- Validation: `validation/bounds.json` declared first (587b6b2); run 1 report
  `validation/REPORT-run1.md` (11/12 met; pairwise accidental bound failed — factor 2 explained);
  amendment 1 (c89a7ae) adds a per-plane stream accidental bound.

## In progress
- Validation run 2 with the amended script (`pnpm --filter @muonhub/muography validate`) →
  `validation/REPORT.md`; then commit script + report; switch `lint` script to `eslint src validation`.

## Remaining (in order)
1. Shared contracts: `ChannelEvent.deviceTimeUs`, quantity `channel`, time source `deviceUs`,
   `MuographHour` schema (`packages/shared/src/v2/muography.ts`), built-in `muograph-assumed`
   device type; rules hunk for `deviceUs` + `muographyHours` rules; provider methods
   (interface, memory, firebase) + emulator rules tests (written, not run).
2. Agent `apps/agent/src/muography/`: parse hits, unwrap clock, event building, minute → hour
   counts with live time and provenance, upload; route from the pipeline for multichannel types.
3. `tools/muography-offline/` (Python, numpy/scipy available; pytest).
4. Web `/app/muography`.
5. Docs: `docs/science/MUOGRAPHY.md`, foundation section, STATUS, change note.

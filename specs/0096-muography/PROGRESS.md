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

- Validation run 2: every asserted bound met (`validation/REPORT.md`).
- Contracts (shared `muography.ts`, `deviceTimeUs`, `channel`, `deviceUs`, `MUOGRAPH_ASSUMED`),
  provider methods (memory + Firebase), rules `muographyHours` + emulator test (not run).
- Agent lane `apps/agent/src/muography/` (parser, clock, accumulator, SQLite outbox, attach),
  wired in `runtime.ts`; virtual source preset `muograph`. Milestone branch merged in (e940dba).

## Remaining (in order)
1. `tools/muography-offline/` (Python, numpy/scipy available; pytest).
2. Web `/app/muography`.
3. Docs: `docs/science/MUOGRAPHY.md`, foundation section, STATUS, change note.

## Rule
Before every push: typecheck, lint, test of touched packages, `npx prettier --check`; never push red.

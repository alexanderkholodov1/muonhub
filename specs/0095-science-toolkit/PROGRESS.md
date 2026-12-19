# 0095 — progress (resume point)

Branch `v6.0.0-alpha.0.4.3/095-add-science`, worktree `Fauns/muonhub-v6-science`.

## Done (committed, checks green)
- Spec `spec.md`.
- Physics (`packages/physics/src/`): `special`, `align`, `normalize`, `compare`, `coincidence`,
  `geometry`, `calibration-routines`, `quality`, `card`, `recipe` (+ tests); `validation.test.ts`
  (B-M3-05, simulator as devDependency). Exports appended at the end of `index.ts`.
- Shared contracts: `science.ts` (Recipe, View, DerivedSeries, RAW_VIEW_ID); calibration origin
  `suggested` → `automatic`, per-parameter `routine`.
- Data provider: `ScienceApi` (`science-api.ts`, `memory-science.ts`, `firebase-science.ts`),
  Firestore rules block "Recipes, views and derived series", emulator test
  `rules-v2/science.emulator.test.ts` (written, NOT run — coordinator runs emulator suites).

## In progress (web, `apps/web/src/features/science/`)
- Written and typechecking: data/compute/export helpers, SvgChart, CardPanel, ComparePage,
  CoincidencesPage, AssemblyEditor, CalibrationManager, DevicePage, StreamScience; strings in
  `i18n/en-science.ts` (spread into `en.ts`).

## Remaining
- Routes `app/app/compare`, `app/app/coincidences`, `app/app/device`; mount AssemblyEditor in
  StationView, StreamScience in StreamDashboard, device links; nav links in SiteHeader account menu.
- Web tests (compute.ts, calibration-helpers, pages render with memory provider), lint, prettier.
- Docs: THEORETICAL-FOUNDATION pointers, change note, plan ledger.

# 0095 — progress (resume point)

Branch `v6.0.0-alpha.0.4.3/095-add-science`, worktree `Fauns/muonhub-v6-science`. Spec: `spec.md`.
Milestone branch `v6.0.0-alpha.0.4.3/toward-v6.0.0` merged in (fb8d188).

## Done
- cc6ad5f spec · 03a948a physics (`packages/physics/src/`: special, align, normalize, compare,
  coincidence, geometry, calibration-routines, quality, card + tests, `validation.test.ts` B-M3-05)
- 0f62748 contracts (`packages/shared/src/v2/science.ts`; calibration origin `suggested` →
  `automatic`, optional `routine`) and `packages/physics/src/recipe.ts` (`applyRecipe`)
- 0fc5a19 data provider `ScienceApi` (memory + Firebase), Firestore rules, emulator rules test
- 6a59821, e9944a3 web: `apps/web/src/features/science/*`, routes `app/app/{compare,coincidences,
  device}`, AssemblyEditor in StationView, StreamScienceSection in StreamDashboard, device links,
  nav links, strings in `i18n/en-science.ts`
- 39d27f4 web tests (`features/science/science-helpers.test.ts`, `test/science.test.tsx`)
- Docs: `changes/095-add-science.md`, spec task boxes.

## Not done / not verified
- Emulator suites NOT run: `pnpm --filter @muonhub/data-provider test:emulator` (includes
  `src/rules-v2/science.emulator.test.ts`). No provider-level emulator test of the science methods.
- `docs/science/THEORETICAL-FOUNDATION.md` pointers not written (sections 7 and 10 should point to
  `coincidence.ts` net formula N_net = (N_obs − A)/(1 − A/N_ref), exact accidentals
  N₁(1 − e^(−2τR₂)), `geometry.ts` acceptance, Bretherton n_eff in `compare.ts`).
- Pages never seen in a browser; no polish (Spanish, mobile, dark, a11y) — waits for approval.
- Live-window coincidences source untested against a real agent.

## Decisions
- Recipes are station-scoped; views per stream snapshot the steps; ids `${id}_v${version}`.
- Derived series = one Firestore doc ≤ 10 080 points, labelled, written only on explicit request.
- Amplitude threshold applies only on hourly histograms (snapped up to a bin edge), never on
  minute means; such views fall to hourly cells.
- Net coincidences corrected for reference events already holding a true partner (above);
  overlap time from firing channels only (veto excluded).
- SvgChart (own SVG) for non-time charts and PNG export instead of uPlot.
- Web depends on `@muonhub/physics` and `@muonhub/simulator` (demo source).
- Physics input types allow `| undefined` on optional fields (exactOptionalPropertyTypes vs zod).

## Pitfalls
- Web typecheck needs built `dist` of shared, simulator, physics, data-provider, ui (`pnpm build`).
- i18n test forbids any literal JSX text, even symbols (`·`, `±`, `%`): use keys.
- Memory provider validates ids (20–64 alphanumerics) and minute `amplitude` when n > 0.
- Physics heavy tests need explicit timeouts; coverage run is ~2× slower.

## Verify
```bash
export PATH="/c/Program Files/nodejs:$PATH"
pnpm build
for p in shared physics data-provider web; do pnpm --filter @muonhub/$p typecheck && pnpm --filter @muonhub/$p lint && pnpm --filter @muonhub/$p test; done
npx prettier --check apps/web/src/features/science packages/physics/src packages/shared/src/v2 packages/data-provider/src/v2
```

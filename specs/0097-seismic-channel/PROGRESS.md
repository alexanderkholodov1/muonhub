# 0097 — progress (resume point)

Branch `v6.0.0-alpha.0.4.3/097-add-seismic`, worktree `Fauns/muonhub-v6-seismic`. Spec: `spec.md`
(FR1–FR13, CA1–CA13). Work stopped on the maintainer's order; everything below is pushed and green.

## Done (committed, pushed, checks green)

- `50143ff` Spec.
- `8d7cef7` SCI-09 `packages/physics/src/surrogates.ts` (FFT/Bluestein, phase surrogates,
  circular block bootstrap, block-length rule, `surrogateTest`), exported from the physics index.
- `79cfe17` `packages/seismic`: recipe, biquad band-pass, streaming features + STA/LTA catalogue,
  verify, alignment, systematics, OLS, protocol (SHA-256, canonical JSON, pre-registration, pinned
  template hash, max-statistic correlation).
- `e7fc54b` FDSN: query builders, miniSEED 2 (Steim-1/2), StationXML, recorded fixtures.
- `1360b31` Virtual seismometer `packages/simulator/src/seismometer/` (presets, ground truth).
- `e40e58f` Contracts `packages/shared/src/v2/sampled.ts`, `device-types/seismometer.ts`
  (`seismometer-generic`, unverified); provider `packages/data-provider/src/v2/sampled.ts` (memory +
  Firebase, write-once); RTDB rules `sampledMinutes`, `seismicEvents`; emulator tests written, NOT
  run.
- `3895ef4` Agent `apps/agent/src/sampled/` (frames, store `sampled.db`, ingest, uploader, runner,
  `muonhub-agent sampled`); `runtime.ts` refuses a sampled type in the event daemon. CA9/CA10 in
  `sampled.test.ts`.
- `dd4ba1f` CI fix: the false-positive-rate tests use 19 surrogates (exact size α = 0.05), ~0.5 s
  each. The seismic one also had a bug: every trial reused one seed.
- `449b458` Merge of `origin/v6.0.0-alpha.0.4.3/toward-v6.0.0`.
- Last commit: `relativeThresholds` in `packages/seismic/src/systematics.ts` (+ test): vibration
  above 5 × the median band RMS, tilt above 5 × the MAD of horizontal means. Absolute thresholds
  mean nothing until a station's sensor gain is known.

## Half-done: web (drafts, not compiled)

`drafts/` holds web files kept out of `apps/web` so the build stays green. Move each back (drop
`.draft`) and finish:

- `series.ts.draft` → `apps/web/src/features/seismic/series.ts`: pure helpers (feature series with
  null for absent values, coverage, `isSampledDeviceType`). Complete; needs a unit test.
- `useRange.ts.draft` → `apps/web/src/features/seismic/useRange.ts`: reads every page of a ranged
  query through `useResource`. Complete.
- `SampledDashboard.tsx.draft` → `apps/web/src/features/seismic/SampledDashboard.tsx`: charts per
  channel and feature, coverage, event catalogue table, link to `/app/seismic?seismic=<id>`. Needs
  every `seismic.*` key it uses added to `apps/web/src/i18n/en.ts`.

Not written yet (designed): `apps/web/src/features/seismic/SeismicComparison.tsx` and
`apps/web/src/app/app/seismic/page.tsx` (query params `particle`, `seismic`; copy the structure of
`app/app/stream/page.tsx`). The comparison freezes `EXPLORATORY_TEMPLATE_V1` with
`instantiateProtocol` + `freezePreRegistration` on load and shows the instance hash, the template
hash and the canonical protocol. It loads particle minutes (`readMinutes`) and sampled minutes,
draws aligned charts (particle `n`, channel-0 `bandRms`) and counts
`flagSystematics(…, relativeThresholds(seismic))` by reason. A button runs
`runExploratoryCorrelation` inside a `setTimeout` so the busy state shows. The result shows the best
trial, family p, α, "below α = an exploratory signal to investigate, not a discovery", a plain-SVG
histogram of `nullDistribution` with the observed |r| marked, and the limitations. The honesty notice
is always shown (i18n key `seismic.notice` must equal `HONESTY_NOTICE`; test it). Without ids: a
picker listing the station's other streams (`getStream` → `listStreams`).

Remaining web steps: add `"@muonhub/seismic": "workspace:*"` to `apps/web/package.json` and run
`pnpm install --offline`; in `StreamDashboard.tsx`, after `meta` loads, render `SampledDashboard`
when `isSampledDeviceType(device?.deviceType.id)` (small hunk; hooks stay above the return); a link
to `/app/seismic` in the account menu of `components/SiteHeader.tsx` beside "My stations"; a
component test (mock `TimeChart` as `StreamDashboard.test.tsx` does); the CA12 check
`grep -rni predict apps/web/src packages/seismic/src` (only negations allowed).

## Remaining from the brief

- Web (above).
- Docs: a seismic note in `docs/science/THEORETICAL-FOUNDATION.md`, architecture,
  `docs/product/parallel/seismic-channel.md`, a change note in `changes/`.
- Physicist review.
- Coordinator: run the emulator tests `rules-v2/rtdb-sampled.emulator.test.ts` and the new case in
  `firebase-provider.emulator.test.ts` (`pnpm --filter @muonhub/data-provider test:emulator`).

## Decisions and why

- Never prediction. A positive correlation is never a pass condition: tests check the
  false-positive rate on independent AR(1) pairs and the recovery of an injected signal.
- Family-wise max-statistic null over every lag, observable and window, joint surrogates (one seed
  per run), OLS residualization on pressure and temperature: the p-value covers the whole search.
- Band values (bandRms, triggers) are absent during the 40 s warm-up, never 0. Events belong to the
  minute of their onset. Minutes with gaps are discarded with their reason.
- Sampled streams have their own store and outbox (`sampled.db`), so a new kind can never reach the
  event daemon's writers. Raw samples never leave the station (ADR-005); retention 30 days.
- `seismometer-generic` is `unverified`: no real sensor has been checked against it.
- The GE fixture's licence was not checked against its source (attribution DOIs in the header).

## Pitfalls

- Packages export `dist`: build shared → physics → seismic → simulator → data-provider before the
  agent or web typecheck and test.
- Packages use `lib: ES2022` (no `URLSearchParams`, no `structuredClone`). With
  `exactOptionalPropertyTypes`, optional inputs fed from zod types need `| undefined`.
- Python on Windows writes CRLF unless `newline='\n'`; prettier wants LF. `prettier --write` on a
  `tsconfig.json` expands its arrays: edit it by hand.
- Statistical tests over 5 s time out in CI: keep each well under 1 s locally.

## Verify (before every push)

```bash
export PATH="/c/Program Files/nodejs:$PATH"
pnpm install --offline
for p in shared physics seismic simulator data-provider agent; do
  pnpm --filter @muonhub/$p build && pnpm --filter @muonhub/$p typecheck &&
  pnpm --filter @muonhub/$p lint && pnpm --filter @muonhub/$p test || echo "FAIL $p"
done
npx prettier --check $(git diff --name-only origin/v6.0.0-alpha.0.4.3/toward-v6.0.0...HEAD \
  | grep -vE 'pnpm-lock|README.md$|\.draft$')
```

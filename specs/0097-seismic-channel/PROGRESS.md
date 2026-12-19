# 0097 — progress (resume point)

Branch `v6.0.0-alpha.0.4.3/097-add-seismic`, worktree `Fauns/muonhub-v6-seismic`.

## Done (committed and pushed)

- Spec (`spec.md`).
- SCI-09: `packages/physics/src/surrogates.ts` (+ tests: FFT/Bluestein, phase surrogates, circular
  block bootstrap, block-length rule, surrogate test; FPR on AR(1) and injected signal).
- `packages/seismic`: recipe, biquad band-pass, streaming features + STA/LTA catalogue
  (`features.ts`), verify, alignment, systematics, regression (OLS), protocol (SHA-256, canonical
  JSON, pre-registration + pinned template hash, correlation run with max-statistic null), FDSN
  (query builders, miniSEED 2 with Steim-1/2, StationXML, recorded fixtures in
  `fdsn/fixtures/recorded.ts`).
- Simulator: `packages/simulator/src/seismometer/` (virtual seismometer, presets, ground truth).
- Contracts: `packages/shared/src/v2/sampled.ts`, `device-types/seismometer.ts`
  (`seismometer-generic`, unverified), `sample` quantity and `sampling` block on device types.
- Data provider: `packages/data-provider/src/v2/sampled.ts` (write-once sampled minutes and seismic
  events, memory + Firebase), RTDB rules `sampledMinutes`, `seismicEvents`; emulator tests written
  (`rules-v2/rtdb-sampled.emulator.test.ts`, a case in `firebase-provider.emulator.test.ts`) — NOT run.

## In progress

- Agent `apps/agent/src/sampled/`: frame parser, SQLite store (`sampled.db`), ingest, own outbox
  uploader, runner, `muonhub-agent sampled` CLI subcommand; guard in `runtime.ts` so the event
  daemon refuses a sampled device type.

## Remaining

- Web: sampled-stream mode on the stream dashboard; `/app/seismic` page (alignment, systematics
  flags, frozen protocol + result + null distribution + honesty notice); navigation link.
- Docs: THEORETICAL-FOUNDATION seismic note, architecture, `parallel/seismic-channel.md`, change note.
- Physicist review; final report.

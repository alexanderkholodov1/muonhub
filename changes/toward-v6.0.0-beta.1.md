# Toward v6.0.0-beta.1

What a user gets in this release. Compiled into `CHANGELOG.md` when the maintainer merges it.

### Added
- Stream dashboard: pulse-amplitude and live-time charts, ranges from 1 hour to 30 days and a custom day range, and a CSV download of the minutes shown (absent quantities as empty cells). An account page edits the display name. A v5 ↔ v6 parity matrix (`docs/archive/v5/parity.md`).
- Dead time of the MuNRa firmware read as each event's own dead time (µs), as v5 reads it and as a real capture shows; the agent's live time per minute is 60 s minus the sum of the minute's dead times (≈ 9 % on the laboratory detector). The MuNRa device type moves to version 2.
- Offline recording of the demo presentation (`apps/web/scripts/record-demo.mjs`): screenshots of each
  stop at 1366 and 390 px, a walk-through video and an index page, taken from the demo as served.
- `@muonhub/agent` (spec 0087): the headless Node.js 24 daemon replaces the first-attempt agent core. Serial ingest by stable `/dev/serial/by-id` path (`serialport`) or the virtual detector, with robust framing (CRLF/LF/CR, fragments, concatenated `COSMIC` records split as in v5, lossy UTF-8 with the raw bytes kept), reconnect with backoff, and a serial-silence watchdog ("device silent" is not "disconnected" and never produces zero-count minutes). Every raw line is committed to SQLite (`node:sqlite`, append-only layer 0) in batches before anything is derived; only complete minutes are recorded (partial first/last minutes discarded and counted); dead time comes from the device's cumulative counter; sessions end on reset, clock step, loss, configuration change, storage error; crash recovery closes open sessions and rebuilds hour summaries from the local minutes. A durable outbox uploads minutes, hour summaries and session records in order with one write in flight per kind, classifies transient / unknown (read-back before retry) / permanent outcomes, pauses instead of parking when the session is signed out, and parks rejected items without blocking later ones. Local web panel on `127.0.0.1` (token file, Host/Origin/CSRF checks, setup wizard, outbox retry/export), raw mirror (daily log and Unix socket), `muonhub-agent capture`, the v5 compatibility WebSocket bridge, a hardened systemd unit, and an Ubuntu x64 installer that verifies the Node bundle checksum. See `docs/operations/AGENT.md`.
- Domain contracts v2 in `@muonhub/shared` (`v2` namespace, zod 4): users, stations with private
  exact location and owner-chosen public precision, sharing and immutable ownership transfers,
  device types (CosmicWatch v2, v3X, MuNRa built in), devices with geometry, assemblies, versioned
  calibrations, streams with random ids, sessions with time provenance, complete-minute records with
  counter-based live time, day summaries without zero-filled gaps, live and status records,
  multichannel and sampled data, agent raw lines, and the access mirror and audit entries.
- A compact Realtime Database form for minute records with a lossless round trip.
- `docs/architecture/DATA-MODEL.md`: entities, Firestore and Realtime Database paths, key table,
  budget estimates, and the v5 → v6 field mapping.
Data layer v2 in `packages/data-provider` (`v2` namespace): a `DataProviderV2` interface split by responsibility, a Firebase implementation (Firestore for metadata and summaries, a flat Realtime Database for minutes, the live window and status) and an in-memory implementation for consumer tests. Minutes are write-once with cursor-paginated range reads, the live window is pruned by time with unique keys, invalid stored records are returned as quarantine counts, and no Cloud Storage API exists.
- The `muonhub` Firebase project has its Firestore database (Standard, `nam5`, delete protection),
  the `MuonHub web` app registration, and the v2 Firestore rules, indexes and Realtime Database rules
  deployed.
- Security rules v2 for Cloud Firestore (`infra/firebase/firestore.rules`) and the Realtime Database
  (`infra/firebase/database.rules.json`): deny by default, every field validated, owner-only
  sharing, visibility, location and ownership transfer (with an immutable transfer record),
  random stream ids, write-once complete minutes, a bounded live window, and anonymous access
  only to public station projections, public day summaries, and the public status node.
- Firestore composite indexes (`infra/firebase/firestore.indexes.json`) for the constrained queries.
- An emulator test matrix (Auth + Firestore + Realtime Database) with real identities — anonymous,
  stranger, viewer, editor, the agent's editor account, owner, admin, former owner after a
  transfer, and a removed editor — for every path and query, including negative tests.
- Station, stream and transfer ids are long random ids (20 characters from a 62-character alphabet,
  generated with a cryptographic RNG) that never contain the owner's uid, so public data (station
  projection, public status, day summaries) holds no user ids; claiming an id that already exists is denied.
- Data provider: refresh-token sessions (`getRefreshToken`, `signInWithRefreshToken`, `checkSession`) in the Firebase and in-memory v2 providers, so the agent restores its session after a restart without the password; a revoked, expired or disabled account is reported as `unauthenticated`.
- `@muonhub/simulator` (spec 0086): tier-1 synthetic data generator — seeded xoshiro128** PRNG, Poisson arrivals with pressure (β), diurnal, and Forbush modulation, exact Moyal amplitudes with noise and saturation, noise triggers, non-paralyzable dead time, device clocks with drift, jitter, and rollover, USB-latency host time, gaps, resets, and malformed lines, stacked devices with true and accidental coincidences, ground truth, CosmicWatch v3X and MuNRa renderers, the `LineSource` interface, `createVirtualDetector` (fast and paced), and scenario presets. All output is synthetic.
- Field-validation reconciliation in the agent (`validation/reconcile.ts`): local minutes, cloud
  minutes and planted truth compared minute by minute; an opt-in emulator rehearsal (`pnpm rehearsal`).
- End-to-end suite for the web app (Playwright, desktop and phone) on the Firebase emulators with the
  v2 rules, run in CI; the data provider is created after the first browser render so hydration
  matches the static export.
- Network map (`/network`, spec 0091): public stations from their projections only — a point only
  where the owner chose exact or approximate precision, every other station listed at its chosen
  precision and never placed on the map; device count and active-device state. Creating a device on
  a public station refreshes its projection.
- Public landing (`/`, spec 0092): a 3-D planet where MunHub's detectors are seen and every real
  detection of the LEOPARD lab detector falls onto Quito moments later; munhub-lab's live readout
  (running count, last minute with ±√N, SiPM, temperature, pressure); a live strip of particles as
  they arrive; munhub-lab's four charts over 1, 6 or 24 hours; the pulse-height spectrum; every public
  munhub-lab detector with a sparkline and a 2026 timeline; an animated diagram from cosmic ray to
  screen; cutoff rigidity on one scale. A night sky throughout, in cyan, MunHub gold and cosmic
  violet. The network page lists the detector with its live state beside the map. A script deploys
  the web app to a Firebase Hosting preview channel of `muonhub`.
- Stream dashboard (`/app/stream?id=…`, spec 0090): per-minute charged-particle rate, pressure and
  temperature charts that break at gaps, the mean rate with its Poisson uncertainty, coverage, data
  freshness shown apart from the connection, and the recording sessions with their source.
- `apps/v5-mirror` and `infra/demo`: a demo of the v6 web app on the Firebase emulators, fed every
  minute by a read-only mirror of the running v5 detector (public profile, write-once copies; nothing
  is written to v5 or to any Firebase project), run as restartable user services.
- `apps/web`: the new MuonHub web app on Next.js 16 (static export) and React 19, with validated
  public configuration, one data provider per tab, data hooks with visible loading and error states,
  and English source strings ready for translation (spec 0088).
- Public profile projection `publicProfiles/{uid}` (display name and username, never the email):
  rules with negative tests (no enumeration, no impersonation, no extra fields, removed with the
  account); members now see each other's names. Proposed for the maintainer's decision.
- Accessibility pass on the web app (M2 step 7): WCAG AA contrast for the light accent and the muted
  text in both themes; reduced motion stops utility transitions and animations; a skip link; every
  page keeps an h1 while loading or failing; each chart has a text alternative; the theme is set
  before the first paint (no dark flash). Checked by axe (WCAG 2.2 A/AA and best practices) in the
  end-to-end suite on both themes and both viewports, plus keyboard and reduced-motion tests.

- Four public pages (spec 0093), in English and Spanish, reviewed by the physicist: **Science**
  (cosmic rays, the muon and relativity, what the detector can and cannot tell apart, counting noise,
  corrections, coincidence, Ecuador's cutoff rigidity, space weather, references), **About** (who is
  behind MuonHub and its history from MuNRa), **Join** (the six steps to add a station) and **Open
  data** (licences, what a minute holds, how to cite). The header links Science and Join; the footer
  every public page; each new page has its own tab title.
- A contact address in the footer of every public page and on `/about`.
- `muonhub-dev`, the Firebase project of the betas: web app, accounts by email and password or Google, Firestore
  and the Realtime Database with the v2 rules.
- A **Demo** button on the sign-in page, only when the site runs against the local emulators: it
  signs in to a test account (created the first time) so trying the site needs no real address. A
  build for a cloud project never shows it.

### Changed
- `@muonhub/agent` hardening: the panel port is held by `muonhub-agent-panel.socket` (systemd socket activation) so it survives restarts; `muonhub-agent status` uses a Unix control socket instead of TCP and the token; `panel-url` verifies the listener belongs to the service user; the v5 bridge refuses a missing `Origin` and no longer allows `"null"` by default; the panel has a per-connection failure delay instead of a global lockout; stricter systemd sandboxing; installer validates `--serial`, supports `--bundle-sha256`, stops on a failed GPG check and makes the Node tree `root:root`; a binding-triggered restart now flushes buffered raw lines first.
- zod 4; the first-attempt contracts compile on its `zod/v3` compatibility layer until M1 step 7.
- Physics corrections rewritten per spec 0085: live time from the measured dead-time counter (τ model only as a fallback, never a negative or infinite rate), a barometric β fitted per station with a significance gate and propagated uncertainty, hour-scale persistent anomaly detection, an event-level amplitude spectrum with a saturation bin and Moyal MPV fit, and a noise-threshold suggestion that never removes events.
- `THEORETICAL-FOUNDATION.md` erratum and amendments applied (barometric sign, dead fraction, noise figures for this hardware, per-station altitude factors).
- Credits state that MuonHub was created by Alexander Kholodov and that its first detector is used by
  LEOPARD LAB, USFQ.
- Pull requests never carry tool-attribution lines (CONTRIBUTING, AGENTS, CLAUDE, PR template).
- The proposed step plan of milestone M1 (core + agent) is in `docs/product/plans/M1-core-agent.md`.
- Node.js 24 LTS for the whole repository (`.nvmrc`, `engines`, CI) and pnpm 11.28.
- Shared tool versions come from a pnpm catalog: TypeScript 6.0 (TypeScript 7 waits for
  typescript-eslint support), vitest 5, Node 24 types.
- ESLint 10 with the recommended JavaScript and TypeScript rules and an ASCII-only identifier rule
  for the packages and the agent; the first-attempt web app keeps its own Next.js lint setup until
  it is rebuilt.
- Prettier formatting is checked in CI for code (Markdown is formatted by hand).
- Turborepo hashes every file of a package, caches the static export, and is configured not to
  write into `AGENTS.md`; `clean` also removes TypeScript build-info files.
- Stream dashboard after the physicist review: the uncorrected notice is always shown and names
  temperature too; coverage is measured on minute-aligned ranges; the physics note names Compton
  electrons from ambient gammas and the smaller muon share at altitude; timestamps show their zone.
- `@muonhub/ui` targets React 19, and its `text-secondary` and `text-muted` utilities now resolve to
  the design tokens.
- Contribution rules: commits and pull requests carry no AI or tool attribution.
- The seismic channel (M5) and muography (M6) are part of v6 before `6.0.0`, with backlog items
  B-SE-01…07 and B-MU-01…07, their validation criteria, and what earlier milestones design for;
  Migration + launch becomes M7 and the migration backlog items are renumbered B-M7-01…06.

### Fixed
- Three tests that failed on a loaded machine: a Landau sample computed at 13 times the needed
  resolution, a deep comparison of 10⁵ simulated lines (30 s, now 5 s), and a 150 ms timing margin
  in the panel's wrong-token delay (now 1 s).
- Stream coverage rounds down: 100.0 % only when no minute of the range is missing (1439 of 1440
  minutes reads 99.9 %, not 100.0 %).
- The device-type list asks only for what the rules grant (published types, plus the signed-in
  author's own): the unconstrained list was denied to every non-admin, so no member could open
  the new-device form. Emulator and end-to-end regression tests.
- The agent reports the release version from the shared constant; a test keeps every package in
  lockstep.

### Removed
- Removed the first-attempt v1 contracts (`@muonhub/shared`, non-v2), the first-attempt Firebase provider and its serializer and legacy emulator tests (`@muonhub/data-provider`, non-v2), and the unused `firebase-admin` dependency; nothing imported them since the v2 rebuild.
- The first-attempt Realtime Database rules and the Cloud Storage rules and emulator (no Cloud
  Storage on the free tier); the first-attempt emulator tests no longer run.
- The first-attempt web app (`legacy/web-first-attempt`, about 6 000 lines never built since the
  v2 rebuild); it remains in the git history.
- The Tauri/Rust shell of the agent (superseded by the headless daemon, ADR-007).

### Changed (2026-12-05)
- The web shows its version in the footer, and the agent reports it with every session: the release,
  or how far a build is past it, computed when it is built.
- The web, its tests and the agent's tests build and run the same on Windows, macOS and Linux.

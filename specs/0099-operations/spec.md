# 0099 — Operations: admin area, usage and quota monitor, account deletion

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security and code reviewers before the PR
- **Depends on:** spec 0084 (rules v2, admins, audit), 0098 (catalogue statuses), ADR-005, ADR-009;
  ledger [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md) B-M4-06, B-M4-12, OPS-15

## Context

ADR-005 §4 promises "a usage monitor in the admin area" that shows consumption and the remaining
runway against the Spark quotas, and D6 (ledger) agreed an admin area. Accounts can be created but
not deleted (OPS-15). This spec delivers those three parts. The rest of the operations group
(installers B-M4-03, scheduled jobs B-M4-04, vault B-M4-05, historical import B-M4-13, App Check and
Remote Config OPS-14, the D11 proofs of concept) gets its own sections or specs later.

**What the platform allows** (official docs, read 2026-12-20): on Spark there are no Cloud Functions
(Blaze only, <https://firebase.google.com/docs/projects/billing/firebase-pricing-plans>), and real
usage (RTDB storage and download, Firestore reads and writes) is read only from the Firebase console
or the Cloud Monitoring API, which needs a project role (`monitoring.timeSeries.list`,
<https://firebase.google.com/docs/firestore/monitor-usage>,
<https://firebase.google.com/docs/database/usage/monitor-usage>). A browser client cannot read it.
So the monitor works from **usage readings**: figures an admin copies from the console now, and
that the manual job of B-M4-04 will write from Cloud Monitoring once he gives it a service account.
Nothing on Spark can enforce a quota server-side; admission control is a pure function the agent
and the web call.

It is not: "view as user" (deferred, needs a security design), Remote Config flags (OPS-14), email
(Spark has no email service), or any change to production.

## Functional requirements

- **FR1 — Free-tier model (`@muonhub/operations`, pure).** The Spark limits of ADR-005 §4 as data,
  each with its unit and period (`total`, `day`, `month`); thresholds `warning` at 70 % and
  `critical` at 90 % (configurable).
- **FR2 — Runway.** From a series of readings of one resource:
  - a stored total (RTDB storage, Firestore storage): a least-squares line through the readings of
    the last 30 days → growth per day and days until the limit; zero or negative growth → no limit
    reached (`null`), never a made-up number; one reading → no projection;
  - a per-period counter (Firestore reads/writes/deletes per day; RTDB and Firestore download per
    month): the latest reading as a fraction of the limit and, for monthly counters, the end-of-month
    projection at the month's average daily rate so far.
  Every figure keeps its inputs (readings used, date range) so it can be explained.
- **FR3 — Expected load.** From the number of active streams and the declared size of a minute
  record (DATA-MODEL: ≈ 150 bytes), the RTDB growth MuonHub itself expects per day and year, shown
  beside the measured growth so a gap is visible.
- **FR4 — Admission control.** `admit(request, readings, policy)` → `allow` / `warn` / `deny` with a
  human-readable reason: deny a write that would push a resource past `critical`, warn past
  `warning`. Pure; the callers decide what to do with it.
- **FR5 — Usage readings.** `usageReadings/{id}` (Firestore): `takenAt`, `source`
  (`console` | `monitoring`), `recordedBy`, and any subset of the resource figures (non-negative
  numbers). Admins create and read; nobody updates or deletes (a wrong reading is superseded by a
  newer one).
- **FR6 — Admins.** An admin lists admins, adds a user by username and removes one (never the last
  admin, never by removing themselves when they are the only one). Each change writes its
  `adminChange` audit entry in the same batch.
- **FR7 — Audit log.** Admins read the audit log newest first, paged (≤ 50 per page), filtered by
  action.
- **FR8 — Review queue.** Admins see the device types in `review` and with open reports, linked to
  each type's page (where the spec 0098 actions already live).
- **FR9 — Announcements.** `announcements/{id}`: text ≤ 500 characters, level `info` | `warning`,
  `startsAt`, `endsAt`, `createdBy`, `createdAt`. Admins create and end them (end = set `endsAt` to
  now; never edit the text); signed-in users read them (they carry the creator's uid, so they are
  not public data, ADR-009); the web shows the current ones as a banner in the app.
- **FR10 — Account deletion (OPS-15).** The user deletes their account from `/app/account`:
  - refused while they own a station (a transfer moves ownership at once, so a recipient owns the
    station too): they transfer or delete each station first; and refused while they are an admin:
    another admin removes the role first, so MuonHub always keeps one admin (Proposed: no cascade deletes another person's view of shared data, and raw
    data is never deleted as a side effect, ADR-006);
  - they leave every station they are a member of, then their user document, username claim and
    public profile are deleted in one batch, then the Authentication account (a recent sign-in is
    required; the page asks for it again when Firebase refuses);
  - audit entries they wrote stay (append-only); they hold a uid, no name or email.
- **FR11 — Web.** `/app/admin` (admins only; others see "not allowed", and the rules refuse them
  anyway): sections Usage, Admins, Audit log, Review queue, Announcements. A navigation link shows
  only to admins.

## Non-functional requirements

- `@muonhub/operations` is pure, strict TypeScript, numeric tests for every projection and boundary
  (exactly at a threshold, zero growth, one reading, a reading from another month).
- **Free-tier budget (ADR-005):** the admin page reads at most a few queries per open (readings of
  the last 30 days, one audit page); announcements are one bounded query per app load; no new
  realtime connections.
- **Security (ADR-009):** deny by default; every new path validated field by field; negative rules
  tests with real client identities (anonymous, signed-in user, admin) for readings, announcements,
  admins and account deletion; text rendered as text.

## Data integrity (ADR-006)

Readings are measurements with their source and time, never edited. The expected-load figure is
labelled an estimate. Account deletion never deletes stream data: it is refused while the user owns
stations.

## Design / approach

- `packages/operations/src/limits.ts` (FR1), `runway.ts` (FR2), `load.ts` (FR3), `admit.ts` (FR4).
- `packages/shared/src/v2/operations.ts`: `UsageReadingSchema`, `AnnouncementSchema`.
- `packages/data-provider/src/v2/operations.ts`: `OperationsApi` (readings, admins, audit,
  announcements, account deletion), memory and Firebase implementations.
- `infra/firebase/firestore.rules`: `usageReadings`, `announcements`; account deletion uses the
  existing user, username and public-profile rules.
- `apps/web/src/features/admin/`, `app/app/admin/`; the banner in the app shell; the deletion
  section in `features/account/AccountPage.tsx`.

## Acceptance criteria (verifiable)

- [x] CA1: `@muonhub/operations` tests: runway of a growing, flat and shrinking store; one reading;
      monthly projection; thresholds at exactly 70 % and 90 %; admission at each status.
- [x] CA2: emulator rules tests: anonymous and plain users cannot read or write readings; an admin
      can create but not update or delete one; signed-in users (not anonymous ones) read announcements, only an admin creates
      or ends one, and the text cannot change; adding or removing an admin with its audit entry.
- [x] CA3: provider tests (memory): account deletion is refused while the user owns a station or is
      an admin; it
      removes memberships, user, username and public profile otherwise.
- [x] CA4: web tests: a non-admin sees "not allowed"; the usage section shows status and runway
      from readings; an admin adds a reading.
- [x] CA5: typecheck · lint · build green; every package's tests green with
      `pnpm turbo run test --continue --concurrency=2` (web 130/130 after the fix); the data-provider
      emulator suite 449/449; the Demo seed makes the Demo account an admin. With full parallelism on
      Node 22 two older timing-bound tests (seismic protocol, agent sampled ingest) exceed their 5 s
      limits; alone or at concurrency 2 they pass (for the pending test audit).

## Validation in practice

He opens `/app/admin` on localhost, copies today's figures from the console of `muonhub-dev` into a
reading, and sees the status and runway; a test account is deleted and can no longer sign in.

## Out of scope

Automatic readings from Cloud Monitoring (B-M4-04, needs his service account), "view as user",
reassignment of stations and devices by an admin, email notices. App Check and Remote Config flags:
Part 2 below.

## Part 2 — App Check and feature flags (OPS-14)

- **FR12 — App Check.** The web client starts App Check with the reCAPTCHA Enterprise key id of
  `NEXT_PUBLIC_APP_CHECK_SITE_KEY`, before any other Firebase service, and refreshes its token
  automatically. Without the variable, with the emulators, or outside a browser (the agent) no token
  is sent. Enforcement is a console step, switched on only after the console's metrics show verified
  traffic only (`docs/operations/FIREBASE-SETUP.md` §4); the agent has no App Check provider yet, so
  enforcing Realtime Database or Firestore would block every agent (before enforcement, B-M4-03
  agents need a debug or custom provider).
- **FR13 — Feature flags (D13).** The flags and their defaults are one list
  (`packages/shared/src/v2/flags.ts`: `proofsOfConcept`, off; the first two flags were removed
  by spec 0108). The data
  layer reads them from Remote Config (fetched at most once an hour); only the strings `true` and
  `false` count; if Remote Config cannot be read, the defaults (or the last values read) apply and
  the status says so. The admin area shows each flag, the status and a link to Remote Config;
  flags are published only in the console.
- **FR14 — Analytics** stays off: it waits for a privacy notice, whose words are his to approve.

Acceptance:

- [x] CA6: memory provider: flags off by default, published values apply; only `true`/`false`
      count. Typecheck · lint · build · tests green.
- [ ] CA7 (console, his step): App Check registered in monitor mode on `muonhub-dev`, the beta built
      with its key, and the console shows verified requests.

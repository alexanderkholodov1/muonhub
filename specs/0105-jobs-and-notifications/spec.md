# 0105 — Manual jobs and the notification centre

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Adjutant (writes, implements); security and code reviewers before the PR
- **Depends on:** spec 0099 (usage readings, admins), 0084 (rules), 0103 (history streams), ADR-005,
  ADR-006, ADR-009; ledger [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md)
  B-M4-04. **His answer (2026-12-20):** manual start only (`workflow_dispatch`), no secret; the
  service account waits until he reviews the page himself.

## Context

The free plan has no Cloud Functions, so anything that looks across every user (a silent detector,
the project's real usage, data that disagrees with itself) runs outside Firebase, in GitHub Actions,
with an identity that bypasses the security rules. v5 had none of this (only on-screen toasts). Until
he creates the identity, every job runs against the emulators and in dry-run mode; the workflow can
only be started by hand.

## Functional requirements

- **FR1 — Notifications** (`users/{uid}/notifications/{id}`, Firestore): a record per person,
  private to them: `silence` (a stream of a station they own stopped producing minutes) or
  `integrity` (admins: a daily check found disagreements). The owner lists them (at most 50 per
  query), marks one read once (`readAt`), and deletes them; no client creates one. Deleting an
  account deletes them first. The jobs record each one they send in their own ledger
  (`jobLedger/{uid}-{id}`, closed to every client), so a deleted notification is never sent again.
- **FR2 — Notification centre** (web): the header shows the unread count to a signed-in user;
  `/app/notifications` lists them newest first, marks one read, deletes one.
- **FR3 — Silence job:** for every live stream (`status: active`, not a history stream) whose newest
  complete minute (`status/{streamId}.lastMinuteTs`, not the agent's heartbeat: a running agent
  behind an unplugged detector is silent too) is older than the threshold (default 15 minutes), one
  `silence` notification to the stream's owner, with the id `silence-<streamId>-<lastMinuteTs>`.
  Only the owner: the agent's own account is an editor (spec 0084 FR23) and nothing tells it apart
  from a person yet.
- **FR4 — Usage job:** reads the figures Cloud Monitoring has for MuonHub's free limits and stores a
  usage reading (`source: "monitoring"`, `recordedBy: "jobs"`), the same record an admin types today
  (spec 0099). Metrics (Firebase and Google Cloud documentation, checked 2026-12-20): Realtime
  Database `storage/total_bytes`, `network/sent_bytes_count` (month so far) and
  `network/active_connections` (peak; its name is confirmed at the first real run), Firestore
  `document/read_ops_count`, `document/write_ops_count`, `document/delete_ops_count` (since the
  quota day began, midnight Pacific time). Cloud Monitoring reduces every series of a metric to one
  figure (one bucket over the window, summed across series). Firestore storage and egress, Hosting
  and Auth's monthly
  active users have no metric found: they stay typed from the console. A metric that returns nothing
  is left out of the reading and named in its note.
- **FR5 — Integrity job** (read-only; it reports, it never repairs, ADR-006): for yesterday (UTC)
  and every stream, the complete minutes in the Realtime Database against the day summary's hours
  (minutes and counts); and every `streamStation` mirror marked `history` whose Firestore stream is
  not labelled `origin: "import"` (the known limit of spec 0103). Findings go to the job log and,
  with `--apply`, as one `integrity` notification per admin per day.
- **FR6 — Dry run first.** Every job prints what it would write; only `--apply` writes.
- **FR7 — Workflow** (`.github/workflows/jobs.yml`): `workflow_dispatch` only, inputs `job` and
  `apply` (default false); `permissions: contents: read, id-token: write`; it authenticates through
  Workload Identity Federation (no key stored: the repository variables
  `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT`, which are identifiers, not secrets).
  `MUONHUB_PROJECT_ID` and `MUONHUB_DATABASE_URL` likewise. Without them the run stops with a
  message that names the console steps (`docs/operations/JOBS.md`). Actions pinned by commit.
- **Out for now:** FCM web push (sending needs the same server identity; tokens are not collected
  before he approves it and a privacy line exists), a schedule (`cron`), email.

## Non-functional requirements

- **Security (ADR-009):** the jobs' identity bypasses the rules: each record passes its zod schema
  before it is written; the account gets the least roles (Firebase Realtime Database Viewer,
  Cloud Datastore User, Monitoring Viewer); listed for the security review.
- **Free-tier budget (ADR-005):** the integrity job reads one day of minutes per stream (≈ 216 kB
  per stream); the silence job reads one status node per stream.

## Design / approach

`packages/shared/src/v2/notifications.ts` (contract), `packages/data-provider/src/v2/notifications.ts`
(owner API, both providers), `firestore.rules`; `apps/jobs/` (`@muonhub/jobs`, Node): pure
`silence.ts`, `integrity.ts`, `usage.ts`, an Admin-SDK store (`firebase-admin`, which honours the
emulator variables; its token already carries the `cloud-platform` scope Cloud Monitoring needs, so
no other dependency) and `cli.ts` (`muonhub-jobs <silence|usage|integrity> [--apply]`);
`apps/web/src/features/notifications/`.

## Acceptance criteria (verifiable)

- [x] CA1: rules emulator tests: the owner lists (bounded), marks read once, deletes; another user
      cannot read; no client creates; the owner cannot change other fields.
- [x] CA2: unit tests of the three jobs' logic (silence ids and recipients, integrity findings,
      usage aggregation).
- [x] CA3: emulator run: the silence job in dry run writes nothing; with `--apply` it writes the
      notification once; a rerun adds none, nor does one after the owner deleted it; the owner
      reads, marks read (twice: the second is a no-op) and deletes it through the data provider.
- [ ] CA4: typecheck · lint · build · tests green.

## Out of scope

FCM push, schedules, email, repairs of any data.

# 0098 — Bring Your Own Detector: configuration terminal and device-type catalogue

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); physicist, security and code reviewers before the PR
- **Depends on:** spec 0083 (device types v2), 0087 (agent parser), ADR-004, ADR-006, ADR-009;
  ledger [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md) B-M4-01, B-M4-02

## Context

MuonHub must read detectors it was not written for (session record of 2026-10-02 §3.5, A.7.1). A
device type is already a declarative description of a detector's output (spec 0083); what is
missing is a way for a person to write one from a sample of their detector's lines without editing
code, and a catalogue where types are shared, reviewed and verified.

It is not: an LLM assistant (B-P-03, a later proof of concept), a firmware tool, or automatic
publication — a person confirms every mapping, and only an admin verifies.

## Functional requirements

- **FR1 — One parser.** The agent's device-type parser (`apps/agent/src/parsing/parser.ts`) moves
  to a new pure package `@muonhub/byod`; the agent imports it from there. The terminal validates a
  sample with exactly the code the agent runs.
- **FR2 — Format detection.** From sample lines: the parser kind (JSON object, key-value pairs, or
  columns) and the column separator (whitespace, tab, comma, semicolon); header lines (leading lines
  that are not numeric where the data is) and the column names they give; per column: numeric,
  integer, monotonic (never decreases), constant, min, max, mean, distinct values.
- **FR3 — Proposed mapping.** Each column gets a proposed canonical quantity and unit from its name
  and its statistics (a monotonic integer counter → `eventId`; a monotonic large value →
  `deviceTime` in ms; names with temp/press/adc/mv/dead → the matching quantity), every proposal
  marked `unverified` until the person confirms it. Unknown columns are `ignored`, never guessed.
- **FR4 — Draft and validation.** The person's mapping builds a `draft` device type (validated with
  `DeviceTypeSchema`); it is run over the sample: fraction parsed, header and malformed lines with
  their reasons, the range of every mapped quantity, and problems that block publishing (no field
  maps to the time source the type declares; an `eventId` that decreases; under 80 % of data lines
  parsed).
- **FR5 — Catalogue lifecycle.** Draft (author only) → Community (author publishes; readable by any
  signed-in user) → Under review (author asks) → Verified (admin only). The author may withdraw
  Community or Under review back to Draft; an admin may set any status. Every status change writes
  an audit entry (`deviceTypeStatusChange`) in the same batch. Content changes only as a new version
  while in Draft; published version snapshots are create-only.
- **FR6 — Labels.** `needsReview` and `deprecated`, set by admins only; `open reports` is the count
  of unresolved feedback reports, computed, never stored.
- **FR7 — Feedback threads.** Any signed-in user who can read a type adds a comment or a report
  (≤ 2000 characters); the type's author or an admin marks it resolved; nobody edits another
  person's text.
- **FR8 — Fork.** A user copies a readable type into a new Draft of their own, recording
  `forkedFrom: { id, version }`.
- **FR9 — Sampled and multichannel types** pass the rules (`sampling` is an accepted field).
- **FR10 — Web.** `/app/device-types`: the catalogue (search, status, labels, open reports),
  a type's page (fields, versions, feedback, fork, status actions the viewer is allowed), and the
  terminal (paste or upload a sample → detection → mapping table → validation → save draft →
  publish to Community).

## Non-functional requirements

- `@muonhub/byod` is pure (no I/O), strict TypeScript, unit tests for every detector heuristic.
- **Free-tier budget (ADR-005):** catalogue reads are a few queries per page open; a device type is
  ≤ ~10 KB; feedback is one document per message. No new realtime connections.
- **Security (ADR-009):** deny by default; authors cannot verify their own types or set labels;
  feedback text is bounded and rendered as text; status changes are audited; negative tests with
  real client identities (anonymous, other user, author, admin) in the emulator suite.

## Data integrity (ADR-006)

Device types describe how raw lines are read; they never change stored data. A stream keeps the
device-type id and version it was recorded with; a new version or a status change never rewrites a
stream's past. Proposed mappings are marked `unverified` until a person confirms them.

## Design / approach

- `packages/byod/src/parser.ts` (moved), `detect.ts` (FR2), `propose.ts` (FR3), `draft.ts` and
  `validate.ts` (FR4), `lifecycle.ts` (FR5 allowed transitions, shared by the web and the tests).
- `packages/shared/src/v2/device-type.ts`: optional `labels`, `forkedFrom`; new
  `DeviceTypeFeedbackSchema`.
- `packages/data-provider`: `setDeviceTypeStatus`, `setDeviceTypeLabels`, `addDeviceTypeFeedback`,
  `listDeviceTypeFeedback`, `resolveDeviceTypeFeedback`; `listDeviceTypes` also returns Community
  and Under-review types to signed-in users. Memory and Firebase providers.
- `infra/firebase/firestore.rules`: readable statuses, author transitions, admin-only labels and
  verification, `sampling`/`labels`/`forkedFrom` accepted, `feedback` subcollection.
- `apps/web/src/features/catalogue/` and `app/app/device-types/`.

## Acceptance criteria (verifiable)

- [x] CA1: the agent's tests pass unchanged after the parser moves (`pnpm --filter @muonhub/agent test`).
- [x] CA2: `@muonhub/byod` tests: detection of each separator, JSON and key-value; header names;
      monotonic and constant columns; the MuNRa and CosmicWatch built-in samples produce a draft that
      parses ≥ 99 % of their data lines.
- [x] CA3: emulator rules tests: anonymous reads only builtin/verified; another user reads community
      and review but not draft; an author cannot set verified or labels; an admin can; feedback
      create/resolve/edit permissions; a sampled type can be published.
- [x] CA4: web tests: the terminal turns a pasted sample into a valid draft; the catalogue shows
      status, labels and open reports.
- [x] CA5: typecheck · lint · build · test green, and the emulator suites.

## Validation in practice

A person with a detector MuonHub does not know pastes its output into the terminal and records a
stream with the resulting type through the agent, without any code change. Until then: the two
built-in types are rebuilt from their samples through the terminal (CA2).

## Out of scope

LLM-assisted mapping (B-P-03), the agent installers (B-M4-03, spec 0099), firmware configuration.

## Amendment (2026-12-22, independent security review)

- **FR5:** a draft changes only as a newer version; a status move names the version that was read
  (`conflict` otherwise); a version is written only together with its type and is readable by whoever may
  read the type. A header pattern must be one that cannot take unbounded time.
- **FR10:** the catalogue lists at most 100 types of each kind and shows open reports of one's own types.

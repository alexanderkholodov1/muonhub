# 0107 — Per-minute data of public stations, without an account

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security and code reviewers before the PR
- **Depends on:** specs 0084 (rules v2), 0090 (dashboard), 0091 (network); ledger PAR-03, D4

## Context

The maintainer decided (2026-12-22) that anyone sees the per-minute data of public stations without
an account, at most 7 days per query. It is not the public API (group G) nor per-event data.

## Functional requirements

- **FR1:** `minutes/{streamId}` is readable by anyone while its station is public, only as a query by
  key of at most 1441 records. Members keep unbounded reads.
- **FR2:** the public projection lists up to 20 streams of the station: id, device type id and
  whether it is a history stream. No labels, names or account ids. Editors may refresh the
  projection, which must still match the station; creating a device or a stream refreshes it.
- **FR3:** `readPublicMinutes` reads with short HTTP requests, never opening a Realtime Database
  connection, and refuses more than 7 days.
- **FR4:** `/network/station?id=…` shows rate, pressure, temperature, amplitude and live time for
  1 h, 24 h or 7 days, linked from the network list.

## Non-functional requirements

- **Free-tier budget (ADR-005):** no connection per visitor. A day is about 170 KB and a week about
  1.2 MB of the 10 GB per month, so the page opens on 24 hours.
- **Security (ADR-009):** negative tests: private station, unbounded or oversized query. If App Check
  is enforced on the Realtime Database, these requests must carry its token.

## Data integrity (ADR-006)

Read only: the canonical minutes as recorded, labelled as uncorrected.

## Acceptance criteria (verifiable)

- [x] CA1: rules tests for FR1 with an anonymous client
- [x] CA2: provider emulator test: anonymous read of a public stream in pages; rules test: refusal
  after it turns private
- [ ] CA3: typecheck · lint · build · test green

# 0110 — Experiments: recordings that do not belong to a station's history

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security, physicist and code reviewers before the PR
- **Depends on:** specs 0083, 0084, 0103 (historical import), 0106, 0107; ledger D14

## Context

Some recordings are part of a station's history. In others the detector moved, or something was
changed on purpose: a flight, a mountain, a shielding test. Mixed into a station they would look like
a change of the station itself. The person who imports decides which one it is, MuonHub only suggests,
and the choice can be changed later without altering data (maintainer, 2026-12-22). The recording
named PLANE on the current site is the first one, at the migration.

## Functional requirements

- **FR1 — An experiment is a place.** A station document with `experiment`: explanation, dates, and an
  optional route (2 to 100 points). Its name is the title and `location` is where it started. It has
  what a station has: members, visibility, transfer, deletion with undo, live recording. The kind is
  chosen at creation and never changes.
- **FR2 — Its own page.** A public experiment shows its explanation, dates, route and recordings, also
  the imported ones, at `/network/station`. The network page lists experiments apart, off the
  stations' map and count.
- **FR3 — Moving a recording.** The owner moves an imported stream between their own places. Only its
  link changes; minutes, sessions and summaries stay where they are. The device is copied to the new
  place if it is not there. Live streams never move.
- **FR4 — The choice.** The page of an imported recording asks where it belongs. It suggests an
  experiment when the 10-minute means of the pressure span more than 30 hPa, or those of the rate
  more than a factor of 2.
- **FR5 — Comparison.** The comparison page treats a recording of an experiment like any other stream.

## Non-functional requirements

- **Security (ADR-009):** the route shows where the detector really was, so it is public only with the
  `exact` precision; the rules compare the public copy with the original. Who reads the minutes
  follows the place, changed first in the Realtime Database.
- **Free-tier budget (ADR-005):** a move costs at most 3 writes and the refresh of two public copies.

## Limits

- Calibrations stay with the original device; its copy has none.
- The hint reads only the days shown on the page. It is a hint: a storm or a fault can also cause it.

## Acceptance criteria (verifiable)

- [x] CA1: rules tests: route hidden without the exact precision; the kind never changes; only the
      owner moves, only imported streams, only between their own places
- [x] CA2: provider emulator test: move to a public experiment, to a private one (a visitor loses
      access) and back to the original device
- [x] CA3: web tests: the form, the hint, and the move
- [x] CA4: typecheck · lint · build · test green

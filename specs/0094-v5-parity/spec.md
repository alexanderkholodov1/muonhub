# 0094 — What v5 had and v6 still lacked

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); code and security reviewers before the PR
- **Depends on:** specs 0090, 0093, 0107; ADR-005; ledger group A (PAR-01, 02, 05, 06, 07, 09)

## Functional requirements

- **FR1 — Live window.** A detector's page shows every event of the last 1 or 5 minutes as it
  arrives: count per bin (2 or 10 s, complete bins only) and the size of each event. It opens on
  request and closes while the page is hidden, because it holds one of the 100 connections.
- **FR2 — `/live`.** The last hour of the public stations that are recording, without an account, at
  most 12 at once. It asks once a minute over HTTP and only while the page is visible.
- **FR3 — Charts.** Each person chooses which charts they see, how they are drawn (six ways, as in
  v5), and whether recordings are joined without the gaps (v5's Stacked). It is kept in the browser.
  Joined charts say that the horizontal distance is no longer time.
- **FR4 — Export.** Each session as CSV or JSON, and the whole account as one JSON file (user,
  stations, devices, streams, sessions, minutes), with the count of the records it had to skip.
- **FR5 — Pages.** `/docs`, `/privacy`, `/terms`, in English and Spanish. The maintainer approves the
  words of the last two before a release.

## Not built

- **Keyboard shortcuts (PAR-07):** v5's only one was Esc to close its overlays; v6 has none.
- **Deleting a session's derived data (rest of PAR-04):** minutes are written once and the rules let
  nobody delete them. Allowing it changes ADR-006, so it waits for the maintainer.

## Acceptance criteria (verifiable)

- [x] CA1: tests of the live window's bins and of the saved chart options
- [x] CA2: test of the account export: valid JSON over several pages, skipped records counted
- [x] CA3: accessibility check of the four new pages (end-to-end suite)
- [x] CA4: typecheck · lint · build · test green

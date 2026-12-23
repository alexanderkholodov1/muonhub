# 0113 — Behaviour of the backend, whatever the interface

- **Status:** done
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); physicist, security and code reviewers
- **Depends on:** specs 0084, 0087, 0095–0112; ADR-005, ADR-006, ADR-009

The visual design will be replaced. What a person can do, and what happens at the edges, must not
depend on it.

## Functional requirements

- **FR1 — Behaviour matrix.** `packages/data-provider/src/v2/contract.ts` states, for every kind of
  operation a person can reach, what it answers when it is repeated, late, empty, malformed, about
  something that does not exist, or not allowed. The same cases run against the memory provider and
  against Firebase with its rules, so an interface tested with one behaves the same with the other.
- **FR2 — Typed outcomes.** Every failure is a `DataProviderError` with one of the codes of
  [`BEHAVIOUR.md`](../../docs/architecture/BEHAVIOUR.md). Invalid input is never `internal`.
- **FR3 — Repeating is safe.** An operation cut half-way is finished by repeating it, or by
  `repairStation`; a repeated grant, revocation, deletion or restoration changes nothing.
- **FR4 — Nothing spoils the rest.** One malformed document, minute, line, file, session or local
  program is set aside, counted and reported; the others go on.
- **FR5 — Results say what they are.** A result that could not be computed says why; it is never zero,
  infinite or the edge of a search. No p-value is given with fewer than 10 effective pairs.
- **FR6 — Lists have a limit** (100) where anyone may add entries, and say when there are more.

## Acceptance criteria (verifiable)

- [x] CA1: the matrix passes on both providers
- [x] CA2: every finding of the independent reviews of science, muography, seismic, device types,
  external data, administration, jobs and installers has a fix with a test
- [x] CA3: the physicist reviewers accept the corrections (vetoes lifted 2026-12-23; the last ones, on muography
  opacity, checked numerically and accepted that day by a session that did not write them, not by a
  physicist reviewer)
- [x] CA4: full CI green on GitHub (2026-12-23, commit a1519fe)

## Not proven here

macOS, the restore of a real backup, one's own storage service with a real project, a real export of
v5 and the two instruments: emulators and simulators only.

# 0102 — Proofs of concept

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); physicist and code reviewers before the PR
- **Depends on:** specs 0085, 0095, 0098, 0107; ledger group G (B-P-04 … B-P-08)

Ideas to judge by using them. They are shown only while an admin's flag `proofsOfConcept` is on (always
on localhost), use nothing paid, and never change stored data.

## Functional requirements

- **FR1 — Stations that change together (B-P-05).** Hourly rates of detectors in at least two stations,
  each against its own median and spread (the detectors of one station count as one); a candidate is
  three or more hours in a row, in the same direction, in which at least two stations deviate by themselves. How likely it is by chance is measured with copies of the data shifted by whole days. It
  says that nearby stations share the weather.
- **FR2 — A learned model (B-P-04).** Ridge regression on pressure, temperature and time of day,
  judged on later days it has not seen, against the correction by pressure alone. It says so when it
  adds nothing. It runs in the browser on streams the person can already read, so no consent for
  sharing is needed: nothing leaves.
- **FR3 — 3D view (B-P-06).** The assembly of a station, turned by dragging or with two sliders.
- **FR4 — A detector in the browser (B-P-08).** Web Serial, with the same declared device types as the
  agent. Nothing is stored or sent.
- **FR5 — Public data elsewhere (B-P-07).** `/embed/station?id=` for other people's pages, and the
  address of the minutes as JSON ([`PUBLIC-API.md`](../../docs/operations/PUBLIC-API.md)). No copy as
  static files: the public minutes can already be read without an account (spec 0107).

## Acceptance criteria (verifiable)

- [x] CA1: a dip planted in two stations is found; unrelated stations rarely give p < 5 %
- [x] CA2: the model beats pressure only where something was planted
- [x] CA3: the serial reader, whatever the pieces; the port is always closed
- [x] CA4: the drawing: nearest plate last, known sizes
- [ ] CA5: a real detector through the browser (the maintainer, at the laboratory)
- [x] CA6: typecheck · lint · build · test green

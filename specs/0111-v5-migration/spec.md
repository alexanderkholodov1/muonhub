# 0111 — v5 history into v6

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); physicist and code reviewers before the PR
- **Depends on:** specs 0103, 0110; DATA-MODEL §7; ledger B-M7-01

## Functional requirements

- **FR1 — Input.** The file the Firebase console writes with "Export JSON" for a v5 database, plain or
  gzip, of any size: it is read as a stream and never parsed whole. Nothing here contacts v5.
- **FR2 — One profile at a time, named by the person.** `muonhub-agent import <export.json>` lists the
  profiles; `--v5-profile <name>` imports one into a history stream of the agent's station, private
  or public as that station is. Emails, uids and names of people are never read into the store.
- **FR3 — What a minute becomes.** The mapping of DATA-MODEL §7, shared with the v5 mirror. The count
  is never changed. Temperature, pressure or coincidences that cannot be true are left out and
  counted. A minute with events but no credible amplitude is refused whole. Every minute is
  `nominal` (no live-time correction is possible).
- **FR4 — Repeated minutes.** v5 kept both copies when a file was uploaded over a recording. One stays,
  by a fixed rule: recorded live before uploaded, then by session key. The report says how many were
  repeated and how many disagreed.
- **FR5 — Uploaded files.** v5 kept their incomplete minutes and did not record where their clock came
  from. The minutes next to a gap are discarded, and the session says `anchor: unknown`.
- **FR6 — Range.** `--from` and `--until` split a long history (15 000 Firestore writes a day) and stop
  it where v6 began to record.
- **FR7 — Safe to repeat.** An interrupted import resumes; the same session of a later export has the
  same id, so a second import is recognised. `--dry-run` shows the whole report and uploads nothing.

## Limits

- A live v5 minute during which the cable was unplugged looks complete in v5; it cannot be told apart.
- The real database (`munhub-1`) and the cold copy of `munra-1` have not been read: the first needs
  the maintainer's authorisation, and the second is not on this machine.

## Acceptance criteria (verifiable)

- [x] CA1: streaming reader equal to `JSON.parse` however the text is cut; a cut file is refused
- [x] CA2: repeated, uploaded, refused and out-of-range minutes, each counted; the counts add up
- [x] CA3: on the emulators, under the real rules: interrupted, resumed, and recognised the second time
- [ ] CA4: dry run against a real export, reconciled with what v5 shows
- [ ] CA5: typecheck · lint · build · test green

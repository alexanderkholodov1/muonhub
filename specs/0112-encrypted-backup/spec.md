# 0112 — Encrypted backup and restore

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security and code reviewers before the PR
- **Depends on:** spec 0105; ledger B-M4-05, D7

## Functional requirements

- **FR1 — One file with everything:** accounts (without passwords), every Firestore document, access,
  minutes, sampled minutes, seismic events and complete recordings. Live events and heartbeats are
  left out. A test compares the list with the security rules, so a new collection cannot be forgotten.
- **FR2 — Encrypted before it touches the disk**, with [age](https://age-encryption.org), for the
  public keys given. The machine that makes it cannot open it.
- **FR3 — Never half a backup.** The file gets its name when it is complete, its last line holds the
  counts, and any change is detected.
- **FR4 — Restore only into an empty project,** after reading the whole file. People set a new password.
- **FR5 — Run by a person** (`docs/operations/JOBS.md`), not on GitHub: its reads count against the
  50 000 a day of the free plan, and it holds personal data.

The files are kept in the private repository `muonhub-vault`, one release per backup (D7, decided 2026-12-23).

## Acceptance criteria (verifiable)

- [x] CA1: every collection and node of the rules is covered
- [x] CA2: another key, a cut file and a changed byte are refused; an interrupted backup leaves no file
- [x] CA3: restore drill on the emulators: what comes back equals what was there
- [ ] CA4: a drill with the real project, once an identity can read it
- [x] CA5: typecheck · lint · build · test green

## Amendment (2026-12-22)

- **FR1:** every type of value Firestore can hold is kept and restored exactly, and so is the Google
  sign-in of each account.

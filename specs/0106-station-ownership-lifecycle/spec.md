# 0106 — Station ownership: offers, custody, deletion, and account deletion

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security and code reviewers before the PR
- **Depends on:** specs 0084 (rules v2), 0089 (stations and sharing), 0099 (operations), ADR-006,
  ADR-009; ledger PAR-04, PAR-10, D5, D10, D12 (answered 2026-12-22)

## Context

The maintainer decided that a recipient must accept a station (D10), that an owner can delete one
(D5), and that a person can always delete their account, choosing what happens to each station
(D12). This replaces the immediate transfer of spec 0084 FR8 and the refusal of spec 0099 FR10.

It is not: deleting a single session or minute. Raw and canonical data stay immutable (ADR-006);
only a whole station is deleted, by explicit request.

## Functional requirements

- **FR1 — Offer.** The owner offers a station to one person: `ownershipOffers/{stationId}` (create
  only, one per station) and `pendingOwner` in the access mirror. Nothing changes owner. The owner
  keeps every right and may withdraw; the recipient may decline.
- **FR2 — Acceptance.** Only the recipient accepts, in one batch: the offer is removed, the immutable
  `ownershipTransfers/{id}` record is created and the station changes owner. The recipient then
  claims the mirror, re-shares it with the Firestore members and re-homes the devices. Every step
  after the batch can be repeated.
- **FR3 — Custody.** A reserved owner id, `muonhubCustody`, holds stations nobody owns. The owner
  leaves a station to it with a transfer record. Admins act as owner of those stations: they offer
  them to someone, share, or delete them. Editors keep recording. A pending offer survives the move.
- **FR4 — Admin mirror.** `admins/{uid}: true` in the Realtime Database mirrors the Firestore
  admins, because its rules cannot read Firestore. Adding or removing an admin writes both. The
  first entry is a console step (`docs/operations/FIREBASE-SETUP.md`).
- **FR5 — Deletion.** The owner deletes a station by typing its name: `deletedAt` is set, it becomes
  private, its projection and offer are removed, and its mirror goes to custody with the owner as
  `pendingOwner`, so no client writes or reads its series. The owner restores it for 30 days (it
  comes back private). Then the manual job `purge` removes it.
- **FR6 — Purge job.** `muonhub-jobs purge` lists stations deleted more than 30 days ago; with
  `--apply` it removes their streams, series, devices, recordings and documents. The mirror entry
  stays, so the id is never re-claimed.
- **FR7 — Account deletion.** Always possible after a recent sign-in, except for the last admin, who
  names another first. For each owned station the person chooses: offer it to someone (it goes to
  custody meanwhile), leave it to MuonHub, or delete it. Without a choice, a public or shared
  station goes to custody and a private one with no members is deleted. The steps run station by
  station and can be resumed; the sign-in account is removed last.
- **FR8 — What remains after an account is deleted.** The email, name and username are erased.
  Records that must stay true (transfers, audit, calibration authorship, stream and device records)
  keep the random account id, which no longer leads to a person. The page says so.

## Non-functional requirements

- **Free-tier budget (ADR-005):** a few documents per action; none recurring.
- **Security (ADR-009):** negative tests with real identities for every new rule. Known limit:
  between acceptance and claim, the former owner can still clear `pendingOwner`; the station then has
  the right owner in Firestore and the wrong one in the mirror. It gives nobody new rights.

## Data integrity (ADR-006)

No stored measurement is altered. Deletion is whole-station, explicit and reversible for 30 days.

## Acceptance criteria (verifiable)

- [x] CA1: rules tests: only the recipient accepts; withdrawn, declined or foreign offers do nothing
- [x] CA2: rules tests: custody only by the owner; admins, and only admins, act on custody stations
- [x] CA3: a deleted station refuses minutes, streams and sessions; restoring brings them back
- [x] CA4: provider emulator test: account deletion with each of the three choices and the defaults
- [x] CA5: the purge job removes only stations past 30 days, and nothing in a dry run
- [ ] CA6: typecheck · lint · build · test and the emulator suites green

## Out of scope

Email notices (Spark has no email service); automatic scheduling of the purge (manual start only).

# 0109 — Own storage service: the person's own Firebase project

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security and code reviewers before the PR
- **Depends on:** spec 0108 (pieces), ADR-005 §5, ADR-006, ADR-009; ledger D11, B-M4-11

## Context

Anyone, not only universities, can keep their complete recordings in a storage service of their own,
from their account and at any time (maintainer, 2026-12-22). It is one of the two ways out when the
space in MuonHub fills. The first service is a Firebase project of the person; others can follow.

**Why this is not what ADR-005 §5 forbids.** That section forbids MuonHub from spreading its own load
over several projects to avoid limits. Here each person opens, owns and controls one project for
their own data, under their own account and quota. MuonHub creates none and keeps nothing there.

## Functional requirements

- **FR1 — Same pieces.** The project holds the pieces of spec 0108 under
  `muonhubRaw/{streamId}/pieces/{id}`, readable without MuonHub (gzip text).
- **FR2 — Connecting.** On the account page the person pastes the configuration of their project.
  MuonHub keeps only its public values (`apiKey`, `projectId`) in `ownStorage/{uid}`, which only that
  person reads. `infra/firebase/own-storage.rules` are the rules to paste: they let in only the
  accounts they name.
- **FR3 — The recording computer.** `muonhub-agent own-storage connect` signs in to the project,
  checks that its rules accept the account, and from the next start sends the pieces there instead
  of to MuonHub. `status` and `disconnect` complete it.
- **FR4 — On the web.** A detector's page opens the project with its email and password, shows and
  downloads the recordings there, and moves those in MuonHub to it: each piece is read back and
  compared before MuonHub's copy goes to the trash (30 days).
- **FR5 — Per-minute data stays in MuonHub.** Charts, sharing and the public network do not depend on
  anyone's project.

## Non-functional requirements

- **Security (ADR-009):** the password goes only to the person's project. The web keeps that session in
  memory; the agent keeps a refresh token in its private state directory. Neither reaches MuonHub.
- **Free-tier budget (ADR-005):** 1 GiB of the person's free plan holds about a year of one detector.

## Limits

- Members of the station do not see recordings kept in someone's own project.
- If the agent cannot read its link file, recording goes on and the pieces wait on that computer until it
  is connected again; they never go to MuonHub instead.
- If the person deletes their project, MuonHub cannot recover what was there; the recording computer
  still has its copy.

## Acceptance criteria (verifiable)

- [x] CA1: agent emulator test with the shipped rules: an account they do not name is refused; then
      connect, restart, upload, no duplicate, disconnect
- [x] CA2: rules test: only its person reads or writes the link; no password field is accepted
- [x] CA3: web tests: move and free the space; a copy that reads back different keeps MuonHub's
- [x] CA4: typecheck · lint · build · test green
- [ ] CA5: tried with a real project by the maintainer

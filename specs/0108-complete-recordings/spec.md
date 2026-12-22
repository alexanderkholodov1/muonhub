# 0108 — Complete recordings in the cloud, with a space per person

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); security and code reviewers before the PR
- **Depends on:** ADR-003 §7 and §9, ADR-005, ADR-006; specs 0084, 0087, 0106; ledger D11, B-M4-10

## Context

Whoever records chooses between a **simplified** recording (one row per minute) and a **complete** one
(every line the detector sent). The choice is theirs, never an admin's, and can change at any time
(maintainer, 2026-12-22). Each person has an assigned space. This replaces the "admin-gated" raw
upload of ADR-006 and of specs 0083 and 0087.

It is not real-time per-event data, and not storage in the user's own service (spec 0109).

## Measured size

From the real capture of the display-case detector (302 lines in 119 s, about 150 per minute): one
line takes 59 bytes, and 12 to 13 once compressed in long pieces. That is **2.7 to 2.9 MB per day**,
so 100 MB hold about **35 days** of one detector. A column layout saves about 25 % more; plain lines
were kept because anyone can open them without MuonHub.

## Functional requirements

- **FR1 — Choice.** `streams/{id}.recording` is `complete` or absent (simplified), with
  `recordingSince`. The owner and editors change it. The agent reads it every 10 minutes.
- **FR2 — Pieces.** The agent builds pieces from its local raw layer: one session, at most 6 hours
  (aligned to 00, 06, 12, 18 UTC) and at most 40,000 lines. A piece is gzip text, one line per
  record: milliseconds since the previous record, a tab, the text as the detector sent it.
  A line that text cannot hold exactly has `=` instead of the tab, then its bytes in base64.
- **FR3 — Separate queue.** Pieces never delay minutes. A piece already stored is recognised by the
  SHA-256 of its text, so a repeat never duplicates it.
- **FR4 — Space.** 100 MB per person, counted in compressed bytes over the stations they own; an admin
  can raise it. All people together: at most 700 MB of the 1 GiB of the free tier.
- **FR5 — Full.** When the space is full nothing is lost: minutes keep uploading, the lines stay on
  the recording computer, and the pieces follow when there is room. The agent and the web say so.
- **FR6 — Convert to simplified.** The owner converts a stream's pieces. The web shows the space it
  frees and how many minutes with lines have no per-minute row, and asks for confirmation. Pieces go
  to a trash for 30 days, outside the person's space, and can be restored if they fit.
- **FR7 — Ownership.** The space used follows the station: to its new owner, or to MuonHub's custody
  when it is left or deleted (spec 0106).
- **FR8 — Download.** Members download a stream's pieces as one `.tsv` file.
- **FR9 — Purge.** The manual job `purge` removes trash older than 30 days and corrects the counters.

## Counters

`stationStorage/{stationId}` (bytes, trash, who is charged), `storageUse/{uid}` (bytes, limit) and
`storageTotals/all`. Every change to a piece is one batch with the three; the rules check that each
one moves by exactly the size of the piece, and that the declared size is the real one.

## Non-functional requirements

- **Free-tier budget (ADR-005):** 4 pieces a day per detector, 5 writes each. Lists never download
  the contents: they live in their own document.
- **Security (ADR-009):** the space of a person is a fair share, not a barrier against someone who
  opens many accounts; the total is the barrier.

## Data integrity (ADR-006)

Layer 0 is copied, never altered. The copy on the recording computer is never deleted by this
feature. Converting removes a cloud copy, by explicit request and with 30 days to undo.

## Acceptance criteria (verifiable)

- [x] CA1: rules tests: false size, skipped counter, wrong payer, over the limit, over the total and
      foreign station are refused
- [x] CA2: agent test: the pieces of a simulated recording rebuild every raw line exactly
- [x] CA3: agent test: with the space full, minutes keep uploading and pieces resume afterwards
- [x] CA4: provider emulator test: convert, restore, and move with the station
- [ ] CA5: typecheck · lint · build · test green

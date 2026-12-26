# 0115 — The plan of a seismic analysis, stored before the data are read

- **Status:** done
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent; physicist and security reviewers
- **Depends on:** spec 0097 (FR7, FR13), spec 0113; ADR-006, ADR-009

## Context

Spec 0097 freezes the protocol of an exploratory correlation by its hash before anything is computed, but keeps
it only in the browser: nobody can show later that it was fixed first, nor how many were tried. The
maintainer's decision of 2026-12-23: store it.

What a stored plan shows depends on its dates. If the server received it before its span began (two minutes, which the
database allows a clock to be ahead), the data did
not exist and nobody can have looked at them. If the span is in the past, it shows only that the plan
existed before MuonHub ran it: the same data may have been seen on a dashboard. The two are never given
the same name.

## Functional requirements

- **FR1 — Record:** `streams/{particleStreamId}/plans/{hash}`: the canonical text of the protocol, the seismic
  stream, the author and `registeredAt`, the time of the server. The id is the SHA-256 of the text.
- **FR2 — Rules:** the time is the server's own (`request.time`), never the client's; the id must be the hash
  of the text, which the rules compute again. Nobody changes or deletes a plan; it goes away only with its
  station. It is created, in their own name, by the owner or an editor of the particle
  stream's station who may read the seismic one, and read by whoever may read the particle stream. A list asks for at most 100, and the
  older ones are read page by page.
- **FR3 — Stored first:** the page stores the plan and only then reads data. If it cannot be stored, nothing is
  read.
- **FR4 — A span to come:** a plan may cover the next 7, 14 or 30 days. Its data are read, and its test
  computed, only once the span has ended by the server's clock, so the test is not computed early. This is
  not blinding: the data stay visible on the dashboard, and a plan never run stays listed.
- **FR5 — What is said:** each plan carries the time of the server and either "fixed before the data existed" or
  "its days had already begun: some or all of the data existed". How many plans are stored is always shown,
  and beside the p-value, that it is not corrected for the other plans of the particle stream.
- **FR6 — Running a stored plan:** what is run is what was stored. A plan is not opened, and is counted, when its
  text does not match its hash or its record, gives another time than the server's (5 minutes at most between
  them), or is not one of MuonHub's committed templates: another text could name a method that is not the one
  that runs.
- **FR7 — What a result was computed on:** the time, the minutes read of each stream, the SHA-256 of those
  minutes, the covariates used and the version of the program. The hash of a plan covers none of these.
- **FR8 — Backup:** plans are part of it, with the time as the server wrote it.

## Out of scope

- Storing results. The same plan on the same data gives the same result (the seed is in the plan), but
  minutes that arrive after a run change the data: the data hash tells it.
- A public registry, or a DOI per plan. To show a plan to somebody outside, its text and hash can be copied.

## Acceptance criteria

- [x] CA1: the rules refuse a time chosen by the client, a text that is not the id's, a change, a deletion, a
  stranger, and a plan in somebody else's name (emulator tests).
- [x] CA2: both providers give the same answers (behaviour matrix).
- [x] CA3: when storing fails, no minute is read; a plan whose span has not ended cannot be run.
- [x] CA4: a plan with its server time comes back from a backup unchanged.

# 0103 — Historical import of detector files through the agent

- **Status:** in-progress
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Adjutant (writes, implements); security, physicist and code reviewers before the PR
- **Depends on:** spec 0084 (rules v2: `since`, write-once minutes), 0087 (agent pipeline), 0100
  (bundles), ADR-006, ADR-009; ledger [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md)
  B-M4-13, D4; v5 behaviour: `public/js/session-manager.js` and `public/tools/serial_bridge.py` on
  `origin/v5-production` (inventory: `docs/archive/v5/inventory/data-and-accounts.md` §4.5–4.6)

## Context

v5 let a user upload a detector log file into a profile (session-manager.js). v6 agreed to do it
through the agent (D4), so imported data passes through exactly the parser, classifier and
aggregator that live data does. Two facts shape the design:

- **The rules refuse backfill.** A stream's `since` is its creation time (within the last 7 days),
  and no minute before `since` is accepted (spec 0084 FR15–FR16). That guarantee, "nobody rewrites a
  live stream's past", stays. History goes into its own **history stream**, labelled as imported,
  whose `since` may be in the past (D14, Proposed).
- **v5 invented times.** It rescaled a file to exactly 24 h (legacy uploader), anchored at "today"
  or at the file name's date at local midnight, and did not strip the bridge's time prefix (its
  columns shifted by two). v6 never makes up a time: every line's time comes from the file or from
  an anchor the user gives.

It is not: the v5 → v6 migration of per-minute records (v5 JSON sessions, profile JSON, CSV
exports). Those are minutes with v5 semantics (`cc == ec`, dead time as a raw sum, last-value
temperature and pressure, partial minutes kept); their mapping lives once, in the migration tool
(B-M7-01, spec 0101).

## Functional requirements

- **FR1 — Formats and their times** (`apps/agent/src/import/formats.ts`, pure):
  - `agent-mirror`: the agent's raw mirror (`<ISO-8601 UTC>\t<line>`); each line's own time.
  - `v5-bridge`: the v5 bridge file (`YYYY-MM-DD HH:MM:SS.mmm\t<line>`, the lab PC's local time,
    `#` comment lines); the prefix is stripped and the time read with the `--utc-offset` the user
    gives (required: the file has no zone).
  - `detector-log`: bare detector lines. Times are `anchor + (deviceTime − first deviceTime)`; the
    anchor is the `--- Log started … at <time> ---` header (read with `--utc-offset` when it has no
    zone) or `--start <ISO with offset>`. Without either the import is refused. Device-time resets
    end the timed part: later lines are not timed and are counted, never guessed.
  - The format is detected from the first data lines; `--format` overrides it. `.gz` files are read
    through gunzip.
- **FR2 — Same pipeline.** Lines go through `LineClassifier` (sessions, resets, rollover, gaps) and
  `Pipeline` + `MinuteAggregator` (complete minutes only, dead time, provenance) into a local store
  of the import, with a monotonic time equal to the line time (no false clock steps). Partial first
  and last minutes are discarded, as for live data (v5 kept them).
- **FR3 — Preflight.** Before anything is uploaded, the command prints: format, lines, parsed share,
  first and last time, sessions, complete minutes, discarded minutes, and the Firestore writes the
  upload costs (sessions and hour summaries). It refuses a file whose parsed share is under 80 % (as
  spec 0098) or whose writes exceed 15 000 (75 % of the 20 000 daily writes): split the file or wait
  a day. `--dry-run` stops after the preflight.
- **FR4 — History stream.** The first import of a file creates, on the agent's bound station and
  device, a stream with `origin: "import"` whose `since` is the file's first complete minute
  (`streamStation.history: true`); later imports may name an existing history stream
  (`--stream <id>`). Live streams keep the 7-day `since` rule unchanged.
- **FR5 — Idempotent upload.** Each file gets its own local store (`<stateDir>/imports/<sha16>/`),
  keyed by the SHA-256 of its decompressed content, with session ids derived from it, so running
  the same import again resumes or adds nothing. Before creating a history stream the agent looks
  for the file's first session in the station's history streams, so the same file (or its gzip
  copy) imported from another machine adds nothing either. An upload with items the server refused
  is reported as incomplete (exit 1), never as done. The normal uploader sends the items to the history stream; minutes are
  write-once on the server, so a minute that already exists is kept and counted, never overwritten
  (ADR-006; v5's "keep uploaded data" is not offered).
- **FR6 — Provenance.** Imported sessions carry `timeProvenance.source: "none"` and an optional
  `importOrigin: { format, fileSha256, anchor }` (`anchor`: `line` for per-line times, `header` or
  `given` for an anchored detector log). The file name is never uploaded (it may hold personal data).
- **FR7 — Event streams only.** Sampled and multichannel device types are refused with a message.

## Non-functional requirements

- Streams the file line by line (`readline`); memory does not grow with the file size.
- **Free-tier budget (ADR-005):** minutes go to the Realtime Database (no Firestore writes);
  sessions and hour summaries are Firestore writes, estimated in the preflight (FR3).
- **Security (ADR-009):** the history flag is create-once; `since` of a history stream is bounded
  (≥ 2010-01-01, ≤ now + 2 min); the Firestore stream's `origin` is immutable; negative emulator
  tests: a live stream cannot take an old `since`, nor gain the flag later.
- **Known limit (for the security review):** the RTDB flag `history: true` (which admits old
  minutes) and the Firestore label `origin: "import"` (which users see) live in two databases whose
  rules cannot read each other. The agent always writes both, but an owner's or editor's own client
  could register a mirror with the flag for a stream whose document has no `origin`, and backfill a
  stream that looks live. Only members with write rights can do it, on their own station; closing
  it needs a server-side check (not available on the free plan) or a periodic audit of the two.

## Data integrity (ADR-006)

The raw lines of the file are kept in the import's local store with their times. Imported minutes
are labelled by their stream (`origin: "import"`) and session (`importOrigin`). Nothing already on
the server is replaced. Times are never fabricated (FR1).

## Design / approach

- `packages/shared/src/v2/stream.ts`: `Stream.origin?: "import"`; `Session.importOrigin?`.
- `infra/firebase/database.rules.json`: `streamStation.history` and the bounded `since`;
  `firestore.rules`: `origin` on streams, `importOrigin` on sessions.
- `packages/data-provider`: `createStream(stream, { since? })` writes the history mirror when the
  stream's origin is `import`.
- `apps/agent/src/import/`: `formats.ts` (FR1), `importer.ts` (FR2, FR3, FR5), `cli.ts` (`muonhub-agent
  import <file> [--format f] [--utc-offset ±HH:MM] [--start ISO] [--stream id] [--dry-run]`).

## Acceptance criteria (verifiable)

- [x] CA1: format tests: each format's time per line; the v5 bridge prefix stripped; a zone-less
      file refused without `--utc-offset`; a detector log refused without an anchor; lines after a
      device-time reset counted, not timed.
- [x] CA2: known answer: simulator lines rendered as an agent-mirror file give the same minutes as
      the live pipeline over the same lines.
- [x] CA3: importing the same file twice adds nothing; a minute already on the server is kept.
- [x] CA4: emulator rules tests for history streams (FR4 and the security requirements), and an
      end-to-end import by an editor-account agent under the real rules (2024 minutes, sessions
      with their origin and end, day summary, nothing refused).
- [x] CA5: typecheck · lint · build · test green (`pnpm turbo run test --continue
      --concurrency=2`; agent 127 + 14 skipped), data-provider emulator suite 456/456, agent emulator
      suite 3 passed (2, the Demo seed and the rehearsal skipped without their variables).

## Validation in practice

A v5 bridge file from the laboratory PC is imported into a history stream of the lab station; its
minutes agree with what v5 showed for the same days, except where v5 kept partial minutes or
shifted columns.

## Out of scope

Per-minute v5 data (JSON, CSV; the migration tool, spec 0101), ZIP archives (`.gz` is read; a ZIP
is extracted first), sampled and multichannel imports, a web upload (the browser cannot run the
agent's pipeline on long files without the agent).

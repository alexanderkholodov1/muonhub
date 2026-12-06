# Session record — 2026-12-05

> Continues [`2026-11-13-SESSION-RECORD.md`](2026-11-13-SESSION-RECORD.md). Opens the milestone
> toward `v6.0.0-beta.1`. Agent: Claude Code (Claude Opus 5.5), one session with one read-only
> auditing subagent.

## 1. Maintainer decisions

| # | Decision |
|---|---|
| 1 | The real-hardware gate before every merge "is an immense obstacle; it only blocks progress". Production always lives normally; development runs on localhost, reviewed after each large step; published betas live on a temporary Firebase link, in `muonhub-dev`. |
| 2 | The seismic channel and muography become parallel projects inside MuonHub, advanced later; now, perfect what exists. |
| 3 | CASPIAN's versioning prevails; MuonHub migrates to it (ADR-010). |
| 4 | The research articles come only when he says the platform is ready. |
| 5 | Remove useless tests and CI: "so many tests that so far have not prevented bugs and errors at all". |
| 6 | Merge `feat/m1-core-agent`, `feat/m2-web-platform` and `feat/m2-public-profile` into the new branch, then delete them. |
| 7 | Approved with the plan: first release `v6.0.0-beta.1`; public profiles ship in it; OpenFreeMap for tiles; betas on `muonhub-dev` (he created it). The contact address was not given: the site shows none. |

## 2. What was found

- **The suites did not run on Windows** **[verified by running]**: the end-to-end script was
  POSIX-only; Playwright's server path came from `URL.pathname` (`/C:/My%20Files/...`); a Next 16
  static export built on Windows writes segment prefetch files as folders, so the browser got 404s
  (a real defect of any Windows build, not only of the tests); `firebase emulators:exec` leaves its
  Java emulators running on Windows; agent tests assumed Unix file modes and sockets, and left SQLite
  files open. All fixed at the root; Unix-only checks run on Linux and macOS and say so.
- **A test that never ran:** the agent's emulator suite was not in CI **[verified]**. It runs now.
- **The test audit** (independent subagent, **[reported]**, spot-checked): most tests guard real
  behaviour — security rules with negative identities, physics known answers, data integrity — and
  several caught real bugs (rules for the device-type list, a hydration bug, members with private
  profiles). Cut: tests of libraries, decoration and colours. Kept against the audit's suggestion:
  the physics result-type test (provenance on every result), the Google popup deadline test (a real
  sign-in failure), the reduced-motion test (accessibility). The simulator's statistical tests stay:
  they are the ground truth of the agent's rehearsal.
- **A full-history secret scan** found five false positives (the RFC 6455 sample WebSocket key, v5's
  public Firebase web configuration, a placeholder); allowed with reasons.
- **An error of this session:** its first seven commits carried a `Co-Authored-By` trailer naming the
  model, against the maintainer's standing rule (AGENTS.md guardrail 10). Later commits carry none;
  rewriting the pushed ones is his decision.

## 3. Open

`legacy/web-first-attempt` (outside the workspace, never built) was deleted on 2026-12-06 at his
decision; it remains in the git history. Next steps: the plan's steps 4–9.

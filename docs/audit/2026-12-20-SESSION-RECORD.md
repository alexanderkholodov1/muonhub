# Session record — 2026-12-20

> Continues [`2026-12-05-SESSION-RECORD.md`](2026-12-05-SESSION-RECORD.md) and the work of
> 2026-12-19 on branch `v6.0.0-alpha.0.4.3/toward-v6.0.0` (ledger
> [`product/plans/v6.0.0.md`](../product/plans/v6.0.0.md)). Agent: Claude Code (Claude Opus 5.5),
> one session; one research subagent (open-data terms, read-only).

## 1. Maintainer decisions

| # | Decision |
|---|---|
| 1 | Approved the rule texts of `AGENTS.md`, `CLAUDE.md` and `docs/process/WORKFLOW.md` §1 and §5 (build what he asked, show it, his approval, then polish; subagents only when they pay for what they cost; state in the repository). The public repository's rules never name his private knowledge base. |
| 2 | Order of work: E (open platform), G (proofs of concept), A (v5 parity), F (migration). |
| 3 | B-M4-04 scheduled jobs: manual start only; the service account waits until he reviews the page himself. |
| 4 | D7 private vault: decided when he reviews each part. |
| 5 | B-P-03 assistant: nothing paid — "there are other ways to connect AIs". |
| 6 | D11 (own database, raw upload) not answered: built as proposed when reached (PoC behind an admin flag, no billing). |

## 2. What was built (all CI green, none in production, no pull request)

| Commit | What |
|---|---|
| `a686dbf`, `0e557a6`, `aec10a5` | CI without the style-only format check; approved rule texts |
| `12c9f56` | Muograph agent test 5.9 s → 1.0 s |
| `c1bdd4d`, `57dd307`, `33df011` | Seismic and muography web pages; `docs/science/MUOGRAPHY.md`, foundation §14 |
| `d32c258`, `1879e06`, `2aa5a40`, `211370b`, `30d2e16` | Spec 0098: `@muonhub/byod` (one parser for agent and web, detection, proposals, drafts checked on a sample, lifecycle); catalogue data layer and rules; `/app/device-types` (catalogue, a type's page, terminal) |
| `59290d6`, `55b62b7` | Spec 0100: `@muonhub/external-data` (SWPC Kp and DONKI storms fetched in the browser; NMDB, GFZ Kp, Kyoto Dst from downloaded files; Forbush detector) and `/app/external` |
| `5a615d4` | Spec 0100: offline stations — `muonhub-agent bundle export|import`, `gps`/`rtc` time provenance |
| `0cdd74f` | `docs/science/OPEN-DATA.md` |

## 3. What was found

- **An author could remove an admin's labels** **[verified by test]** by withdrawing a type to
  Draft and rewriting it, or deleting and recreating it. The rules now keep labels unchanged in an
  author's edit and forbid deleting a labelled draft; emulator tests cover both paths.
- **The uploader sends every outbox item to its own agent's stream** **[verified by reading]**,
  whatever stream the item names. A bundle of another stream would have been uploaded into the
  wrong stream; import refuses it, with a test.
- **CORS of external sources** **[verified 2026-12-20]**: NOAA SWPC and `api.nasa.gov` allow
  browsers; NMDB, GFZ and Kyoto do not, so they are read from downloaded files (no server on the
  free tier).
- **The May 2024 Forbush decrease** in recorded NMDB data: Oulu crosses 3 % at 21 UT on 10 May,
  depth 10.4 %; Mexico 22 UT, 7.5 % **[verified by test]**.
- **Comparison stations for Quito** **[reported by the research subagent, linked]**: by cutoff
  rigidity NMDB Huancayo (12.92 GV) and Chacaltaya (11.80 GV), not Mexico City (8.28 GV) as the
  backlog said. Quito's own cutoff (≈ 12–13 GV) still needs a calculation for the station.
- **A slow series correlates "perfectly" with few independent hours**: the external page shows r
  and n_eff and gives no p-value when n_eff is too small, instead of claiming "too few data".
- Another project's emulator held ports 9099/8080; this session ran its emulators from a temporary
  copy of `firebase.json` on other ports and changed nothing in the repository.

## 4. Verification

Workspace typecheck · lint · build · test green; emulator suites: data-provider 441 (the label
test fixed and re-run), agent 2 passed / 2 skipped (unchanged); GitHub CI green on every push
(last run 50570547997).

## 5. Pending

See [`../STATUS.md`](../STATUS.md) "Resume here (2026-12-20)": the rest of group E, then G, A, F;
his review of every page on localhost; a deep audit of the tests ("seguramente no todas son
necesarias"); reviews before any release PR.

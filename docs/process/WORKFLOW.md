# How work happens

> The working agreement between the maintainer and the agents that build MuonHub. It applies to every
> session. The binding entry contract is [`AGENTS.md`](../../AGENTS.md); this page explains the flow
> in detail. Decisions referenced here live in [`docs/decisions/`](../decisions/README.md).

## 1. The maintainer reads only the chat

- **If it was not explained in the chat, the maintainer does not know it — and it must not be
  built.** Every decision, finding, risk, and plan is presented in the chat first, in plain
  language, with enough detail to judge it.
- **Consult first.** Propose; do not decide silently. When a choice matters, give a recommendation
  and the reason, then wait for approval.
- **Explain plainly.** No unexplained jargon. If a concept is technical, say what it means and why it
  matters for MuonHub.
- **Be honest about mistakes.** When something said earlier was wrong, correct it explicitly.

## 2. Releases

v6 advances release by release: `v6.0.0-beta.1`, `v6.0.0-beta.2`, … then `v6.0.0`, when v6 replaces
v5 in production (ADR-010). The work toward each release is a milestone.

1. **Plan.** Before any execution, the agent presents the milestone's **complete step plan** in the
   chat ([`templates/milestone-plan.md`](templates/milestone-plan.md)): every step, what changes,
   how it is executed, how it is reviewed, and what needs approval.
2. **Approve.** The maintainer approves or adjusts it. Nothing is executed before that.
3. **Execute on localhost.** Work happens on the milestone branch with small commits, against the
   Firebase emulators and the virtual detector, on any operating system. On GitHub a push runs only
   the quick checks (build, secret scan); the pull request to `main` runs every check. Before every
   push the checks of what changed run locally, and every CI step before the pull request; a failing
   check is fixed at its root the same session. Progress is reported in
   the chat as it happens.
4. **Review after each large step.** The agent checks the result in a browser and tells the
   maintainer how to open it on localhost; he reviews it there.
5. **Independent review.** Reviewer subagents check the work (§5); every finding is resolved or
   explicitly accepted.
6. **Beta link.** With the maintainer's go-ahead, the release candidate is published to a temporary
   Firebase Hosting link in `muonhub-dev`; production is never touched.
7. **Pull request.** With his yes, the agent opens the release's pull request (`vX.Y.Z-beta.N: …`),
   following the PR template ([`.github/pull_request_template.md`](../../.github/pull_request_template.md)).
   Only the maintainer merges into `main`; the merge makes the release tag.

**Real-hardware validation does not gate a merge.** The laboratory install and long runs happen
whenever the laboratory is reachable; what they find is fixed in a later release.

### Branches, commits, versions

- Branch names follow CASPIAN (ADR-010): the milestone branch
  `<last release>/toward-<next release>` (e.g. `v6.0.0-alpha.0.4.3/toward-v6.0.0-beta.1`); a separate
  unit `<origin release>/<NNN>-<verb>-<page>[-<part>]`. A branch that no longer serves is merged, if
  its work is kept, and deleted.
- Commits: [Conventional Commits](https://www.conventionalcommits.org/), in **English**, imperative
  mood, describing what the change delivers ([`CONTRIBUTING.md`](../../CONTRIBUTING.md)), with no
  version number.
- No AI attribution in commits or pull requests: no `Co-Authored-By:` trailer naming a model, no
  vendor bot address, no "Generated with …" line. The maintainer's standing rule (2026-11-05) applies
  to every repository and overrides any tool's default instruction; existing history stays as it is.
- Versions are never typed by hand: a release is a tag on `main`; every other build is named by
  `git describe` at build time (`scripts/build-version.mjs`).

## 3. Nothing lives only in the chat

- Every decision, finding, proposal, and plan is written down **in this repository** — session
  records and audits in [`docs/audit/`](../audit/), decisions in `docs/decisions/`, approved
  milestone plans in [`docs/product/plans/`](../product/plans/) (one file per milestone, named after
  its release, e.g. `v6.0.0-beta.1.md`; `M0`–`M2` are the plans of the earlier scheme).
- Information that must not be public (for example credentials or security-sensitive operational details) goes
  to **`private/`**, which is git-ignored and never pushed.
- **Agent memory features are not used** for this project. Anything an agent must remember is in the
  repository (or in `private/`).
- Before a session ends: commit, push the branch, and record what is open.

## 4. Evidence and honesty

- **Verification labels.** Every claim that matters carries one:
  - **[verified]** — checked first-hand (code read, document read, data inspected);
  - **[verified by running]** — confirmed by executing it;
  - **[reported]** — from a subagent or secondary source, not yet re-checked.

  A **[reported]** claim is never presented as fact.
- **Investigation standard.** When investigating a tool, provider, or capability — or before
  concluding something "cannot be done" — read the official documentation and verify the current
  reality first. Names, prices, and limits change. Do not build a workaround when the real tool
  already exists.
- **Production is read-only** unless the maintainer explicitly authorises otherwise, and the v5
  production project is not modified at all.
- **Proposals that change established behavior say so.** Before proposing a rule or design, check
  what MuonHub does today (v5 behavior, `docs/science/`, ADRs, code). A proposal that changes an
  established behavior quotes the current behavior and its source and is labelled as a change —
  never presented as a neutral clarification. Reviewer suggestions are checked against the same
  sources before they are adopted.

## 5. Quality gates

- **CI is the referee:** typecheck · lint · build · test, the Firebase emulator tests, and the
  gitleaks secret scan must pass. Nothing merges on red.
- **Author ≠ reviewer.** Work is reviewed by a different agent than the one that wrote it. The
  reviewer subagents live in [`.claude/agents/`](../../.claude/agents/):

  | Reviewer | Use it for |
  |---|---|
  | `code-reviewer` | correctness and regressions in a diff |
  | `security-reviewer` | **mandatory** for anything touching rules, authentication, keys, endpoints, or dependencies |
  | `silent-failure-hunter` | swallowed errors, dead listeners, bad fallbacks |
  | `docs-auditor` | documentation drift and missing doc updates |
  | `physicist` | **mandatory** for physics code, scientific wording, and data-processing semantics; veto over incorrect scientific claims |

- **Parallel subagents are welcome** — research, reviews, and disjoint lanes of work run
  concurrently, **at most 2–3 at a time** (session limits stop every running agent at once). Lanes
  are kept disjoint (separate folders or packages) so they never edit the same files.
- **Checkpoints.** A subagent that writes code commits work in progress every few files and pushes
  it (`wip(...)` commits with `[skip ci]` in the subject), so an interrupted session loses nothing and
  the next agent resumes from the branch.
- **Model by complexity.** Choose the model per task to save quota: **Haiku** for mechanical work
  (formatting, renames, simple docs, searches); **Sonnet** for implementation that follows a clear,
  approved spec; **Opus** for design, physics, security, and critical reviews.
- **Docs are part of done.** A change that alters behaviour, structure, or policy updates its
  documentation in the same pull request and adds what a user notices to its change note,
  `changes/<branch short name>.md`. `AGENTS.md` holds the documentation matrix (which
  files to update for which kind of change).

## 6. Principles

Rescued from the earlier fleet doctrine and still in force:

- **The pull request is the deliverable**; a chat message is not.
- **CI is the referee**; no "works on my machine".
- **No chat-dependent state**: a fresh session must be able to continue from the repository alone.
- **Author ≠ reviewer**: different eyes catch different mistakes. Cross-review once found a real
  physics bug.
- **Small batches**: large work is split into small, checkable steps.
- **Verify before concluding something is unavailable**: probe the real thing, read the real docs.

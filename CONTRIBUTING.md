# Contributing to MuonHub

MuonHub is built with Spec-Driven Development in a typed monorepo. This guide defines how changes are
proposed, written, described, versioned, and documented. It applies to **every contributor —
human or automated agent** — and complements [`AGENTS.md`](AGENTS.md).

## Workflow at a glance
1. Work is organised in releases ([`docs/product/ROADMAP.md`](docs/product/ROADMAP.md)). The step
   plan toward each release is approved by the maintainer before execution
   ([`docs/process/WORKFLOW.md`](docs/process/WORKFLOW.md)).
2. Implementation follows a spec in [`specs/`](specs/) (new specs start at 0083).
3. Work on a branch, commit often, push the branch, and keep documentation in sync.
4. Ask the maintainer before opening a pull request. A release's pull request opens when CI is
   green, the work is independently reviewed, and the maintainer has reviewed it on localhost or the
   beta link. Real-hardware validation does not gate it (ADR-010). The maintainer merges into the
   protected `main`, and the merge makes the release tag.

## Branches
The milestone branch says where it starts and where it goes: `v6.0.0-alpha.0.4.3/toward-v6.0.0-beta.1`.
A separate branch only for a unit the maintainer may accept or reject on its own, a helper working
in parallel, or a production fix: `<origin release>/<NNN>-<verb>-<page>[-<part>]`, with `verb` one
of `add`, `redo`, `rework`, `polish`, `fix`, `cut` (ADR-010). A branch that no longer serves is
merged into the milestone, if its work is kept, and deleted.

## Commit messages
- [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`
  (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`, …), in **English**, imperative mood.
- The body explains **what** changed and **why it matters**, in product/engineering terms.
- Commits never carry a version number; the build computes its version from the git tags.

## Pull request descriptions — the standard

A PR title and body are **permanent project history**, read by collaborators, future maintainers,
and the public. Write them as a professional record of **what the change delivers and why**.

**Do**
- State the change and the value it adds, neutrally and concretely.
- Describe it from the product's / codebase's point of view (features, structure, behavior).
- Fill in the PR template (`.github/pull_request_template.md`): release, approved plan, review and
  validation evidence, guardrails, known limitations.

**Don't**
- Narrate the authoring process, the options weighed, or the reasoning that led here — that belongs
  in discussion, not in the permanent record.
- Frame the change as a reaction to review ("as requested", "addresses the feedback", "now
  without X", "fixed the issue where it was too …"). Describe the *result*, not the back-and-forth.
- Apologize, editorialize, or explain what something "used to be". The history shows the diff.
- Add AI or tool attribution to a commit or a pull request: no `Co-Authored-By:` trailer naming a
  model, no "Generated with Claude Code" or robot emoji line. **Never** — this is a standing rule of
  the maintainer.

**Examples**

| Instead of | Write |
|---|---|
| "Rewrote the README to be confident and selling instead of apologetic." | "Reframe the README around the platform's scientific value proposition and broaden it for an international audience." |
| "Analyzed the proposed practices and decided which to adopt." | "Add engineering-standards documentation defining the architecture and quality practices." |
| "Fixed the docs as requested; removed the disclaimers." | "Update the user manual to lead with the core concepts and terminology." |

The goal: a reader six months from now learns **what the project gained**, not how the change was
negotiated.

## Documentation is part of every change (Definition of Done)
A change is not done until its documentation is updated **in the same PR**:
- Touch a feature, the stack, the architecture, or the roadmap → update the README and the relevant
  `docs/` page (`product/`, `architecture/`, `science/`, `operations/`, `user-manual/`, `design/`)
  and the spec. The full matrix is in [`AGENTS.md`](AGENTS.md) (guardrail 9).
- Add a change note for anything a user notices (see below).
- Update [`docs/STATUS.md`](docs/STATUS.md) when a milestone or spec changes state.

## Change notes and the changelog
Each branch writes its change note as its own file, [`changes/<branch short name>.md`](changes/):
what a user gets, in one or two sentences per change, never sensitive detail (a vulnerability, a
person's data, what is there "for now"). At release the notes become the `CHANGELOG.md` section of
the number the maintainer chose ([Keep a Changelog](https://keepachangelog.com/) format) and are
removed.

## Versioning
CASPIAN versioning (ADR-010), on [Semantic Versioning](https://semver.org/):

- **A release is a git tag on `main`,** made when the maintainer merges: `v6.0.0-beta.1`,
  `v6.0.0-beta.2`, … then **`v6.0.0`**, when v6 replaces v5 in production. A fix to a live beta
  `v6.0.0-beta.N` is `v6.0.0-beta.N.M`.
- **Every other build is named by `git describe`** from the last release (e.g.
  `v6.0.0-beta.1-21-g1a2b3c4`), computed at build time by `scripts/build-version.mjs`. No version is
  typed by hand into code, `package.json` files, documents or commits.
- After `6.0.0`: the middle digit for new capabilities, the last for fixes to what is in production.

## Quality gates
Every PR runs CI (typecheck · lint · build · test, the Firebase emulator tests, and a secret scan)
and is reviewed by reviewer subagents (`.claude/agents/`) — the author is never the only reviewer —
before the maintainer merges. Live state: [`docs/STATUS.md`](docs/STATUS.md).

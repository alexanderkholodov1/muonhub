# ADR-010 — CASPIAN versioning, local development and release-gated validation

- **Status:** Accepted
- **Date:** 2026-12-05 (the maintainer's decisions of that day)
- **Supersedes:** ADR-008. **Keeps:** the plan-first and nothing-only-in-the-chat rules of ADR-008.

## Context

- **What ADR-008 said:** eight milestones (M0–M7), one branch and one pull request each, opened only
  when the milestone was planned, tested, **validated in real practice with real hardware**, and
  corrected; versions `6.0.0-alpha.<milestone>.<iteration>.<fix>` typed by hand into every
  `package.json`, `MUONHUB_VERSION` and commit subjects; `changelog.d/` fragments.
- **What happened:** M1 waited from November for access to the laboratory PC, so nothing reached
  `main` after M0; M2 was built on top of M1 before its plan was approved; more than 160 commits stayed
  unmerged, and the only public result lived in a preview link about to expire. The hand-typed
  version in `docs/STATUS.md` and the code drifted apart.
- **The maintainer (2026-12-05):** the hardware gate "is an immense obstacle, it only blocks us";
  production always lives normally; development runs on localhost and is reviewed after each large
  step; published betas live on a temporary Firebase link; the seismic channel and muography become
  parallel projects advanced later; the research articles come only when he says the platform is
  ready; **CASPIAN's versioning prevails** and MuonHub migrates to it.

## Decision

### Versions (CASPIAN `system/versioning.md`)
- **A release is a git tag `vX.Y.Z[-beta.N]` on `main`,** made when the maintainer merges. The v6
  line continues from the last tag (`v6.0.0-alpha.0.4.3`): `v6.0.0-beta.1`, `v6.0.0-beta.2`, … then
  **`v6.0.0`**, when v6 replaces v5 in production. The agent proposes each number from what the
  release contains; the maintainer decides.
- **Every other build is named by `git describe`** from the last release, e.g.
  `v6.0.0-beta.1-21-g1a2b3c4`, computed when it is built (`scripts/build-version.mjs`): the web shows
  it in the footer and the agent reports it with its sessions. **No version is typed by hand** into
  code, `package.json` files, documents or commit subjects.
- **Hotfixes** follow CASPIAN: a fix to a live beta `X.Y.Z-beta.N` is `X.Y.Z-beta.N.M`, from the live
  tag, on its own branch.

### Branches
- **The milestone branch** says where it starts and where it goes:
  `v6.0.0-alpha.0.4.3/toward-v6.0.0-beta.1`. Working alone, commit directly on it.
- **A separate branch** only for a unit the maintainer may accept or reject on its own, a helper in
  parallel, or a production fix: `<origin release>/<NNN>-<verb>-<page>[-<part>]`
  (`verb`: add, redo, rework, polish, fix, cut).
- A branch that no longer serves is merged into the milestone (if its work is kept) and deleted.
  Never commit to `main`, never merge, never force-push a pushed branch; ask before opening a pull
  request.

### Environments
- **Production stays as it is.** v5 keeps running from `v5-production` on `munhub-lab.web.app` with
  the real detector, untouched, until the maintainer decides that v6 replaces it (`v6.0.0`).
- **Development runs on localhost** against the Firebase emulators and the virtual detector
  (`infra/firebase/with-emulators.mjs`), on any operating system. After each large step the agent
  checks it in a browser and tells the maintainer how to open it.
- **Published betas** go to a temporary Firebase Hosting link in the project **`muonhub-dev`**.

### When a release is done
- CI green (every step also run locally before each push), independent review, and the
  maintainer's review on localhost or on the beta link. **Real-hardware validation no longer gates a
  merge:** the laboratory install and long runs happen whenever the laboratory is reachable, and
  what they find is fixed in a later release.

### Change notes
- Each piece writes what a user gets in `changes/<branch short name>.md` (one or two sentences per
  change, no sensitive detail). At release the notes become the `CHANGELOG.md` section of the number
  the maintainer chose. `changelog.d/` is retired.

### Scope
- **Parallel projects** inside MuonHub, advanced later and only when the maintainer says so: the
  seismic channel and muography ([`docs/product/parallel/`](../../product/parallel/)).
- **The research articles** (technical and data analysis) are not planned until the maintainer
  confirms the platform is ready.

## Consequences

- `main` receives a release every time one is ready instead of once per hardware-validated
  milestone; the beta link always shows the latest release.
- The M0–M7 structure of ADR-008 and the `ROADMAP.md` of 2026-10-03 are replaced by a release
  roadmap. M0 remains the history of `v6.0.0-alpha.0.4.3`; the work of M1 and M2 is the content of
  `v6.0.0-beta.1`.
- The tag `v6.0.0-alpha` (pre-scheme, June 2026) sorts below every beta, as ADR-008 noted; it has no
  effect.

## Alternatives considered

- **Keeping ADR-008 and waiting for laboratory access:** rejected by the maintainer; it blocked all
  progress for a month.
- **Renaming the M1 and M2 branches:** unnecessary; their work was merged into the milestone branch
  and the branches were deleted (2026-12-05).

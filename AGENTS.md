# AGENTS.md — Agent entry point (START HERE)

> Every agent (any provider, any model) working on MuonHub reads this file **in full** before
> touching anything. It is the binding contract. `CLAUDE.md` adds Claude-Code-specific notes only;
> if they ever disagree, this file wins.

---

## What MuonHub is

MuonHub is an **international open-science tool for cosmic-ray detectors and related instruments**.
Anyone, anywhere, can connect a detector, keep its original data unaltered, analyse it, compare it
with others and share it. Its first station is in Quito, Ecuador; the project is not about that place.

**Current state: v6 rebuild, toward the first beta (`v6.0.0-beta.1`).** Work advances release by
release (ADR-010); production stays on v5 until v6 replaces it at `v6.0.0`. Plan:
[`docs/product/ROADMAP.md`](docs/product/ROADMAP.md) ·
decisions: [`docs/decisions/`](docs/decisions/).

**v5 is frozen.** The previous version runs in production from the `v5-production` branch (Firebase
project `munhub-1`, `munhub-lab.web.app`) with a real detector attached. Never modify that branch,
that project, or its data. v6 lives in the Firebase project `muonhub`; published betas go to a
temporary link in `muonhub-dev`; development runs on localhost against the emulators.

---

## How we work with the maintainer (non-negotiable)

The **maintainer** (Alexander Kholodov) sets direction, approves decisions, and is the only person
who merges. The **agent** is the session he talks to; it plans, builds, reviews,
integrates, and reports.

1. **The maintainer reads only the chat.** Whatever is not explained there, he does not know — and
   what he does not know must not be built. Explain in plain language; avoid unexplained jargon.
2. **Build what he asked, then his approval, then polish.** Build within the agreed scope and show
   it working (localhost or a beta link); correct it until he approves it explicitly. Only then
   polish: devices, themes, translations, accessibility and their tests. Decisions that are his
   (structure, names, money, accounts, publishing, merges) are asked, never taken silently.
3. **Nothing lives only in the chat.** Decisions, findings, and proposals are written down — in this
   repository, or in the git-ignored `private/` folder when they must not be public (e.g. credentials or
   security-sensitive operational details).
4. **No file here holds a changing state.** Decisions, rules and plans are written in this
   repository; what is being done is seen in its branches and pull requests. Never write a progress,
   a claim or a next step in a fixed file, and never leave it only in an agent's memory: the
   maintainer's work records hold it, one file per task.
5. **Say how you know.** Label claims **[verified]** (checked first-hand: code or document read,
   data inspected, official docs), **[verified by running]** (confirmed by executing it), or
   **[reported]** (from a subagent or secondary source, not re-checked). Never relay a subagent's
   claim as fact without checking it.
6. **Investigation standard.** Before proposing or rejecting a tool, provider, or capability, read the
   official documentation and verify the current reality. Do not conclude from stale memory.
7. **A subagent only when it pays for what it costs.** It pays for large work, independent of yours,
   described in a short brief that names the exact files. It does not pay for work you could do next
   with the context you have, nor for several at once just to go faster; when his quota is short, do
   the work yourself, one item after another. The author of a change is never its only reviewer:
   before the release's pull request, use the reviewers in [`.claude/agents/`](.claude/agents/).

Full process: [`docs/process/WORKFLOW.md`](docs/process/WORKFLOW.md).

---

## Terminology (ADR-004 — use these words exactly)

| Term | Meaning |
|---|---|
| **Device** | Always the **physical** hardware unit (e.g. "CosmicWatch #3"). |
| **Device type** | The definition of a kind of hardware: output format, columns, units, channels, default geometry. Shared through Bring Your Own Detector. |
| **Station** | The place and setup where devices are installed: location, public display precision, and visibility (public, institution, private). |
| **Assembly** | The physical arrangement of devices in a station (stacking, separation, tilt). |
| **Stream** | **The space in MuonHub where data lives.** One device at one station produces one stream. |
| **Session** | A continuous recording period inside a stream. |
| **Calibration** | A versioned parameter set of a device, with a validity start. |
| **Recipe** | A reusable processing sequence (calibration, filters, corrections). |
| **View** | A recipe applied to a stream. The **raw view** always exists and is never altered. |
| **Agent** | MuonHub's software next to the devices (PC or Raspberry Pi) that reads them. |

Data belongs to **streams**, never to a "detector". Comparisons are made between **views**.

---

## Guardrails (non-negotiable)

1. **Versions, branches and pull requests follow ADR-010.** A release is a tag
   `vX.Y.Z[-beta.N]` on `main`, made when the maintainer merges; every other build is named by
   `git describe` at build time, and **no version is typed by hand** into code, packages, documents
   or commits. The milestone branch says where it starts and where it goes
   (`v6.0.0-alpha.0.4.3/toward-v6.0.0-beta.1`); separate branches only for a unit he may accept on
   its own (`<origin release>/<NNN>-<verb>-<page>`). Commit often (Conventional Commits, English,
   authored by the maintainer's account, with no AI attribution) and push. On GitHub a push to a
   working branch runs only the quick checks (build, secret scan); the pull request to `main` runs
   every check. Before every push, run locally the checks of what you changed and never push red;
   before asking for the pull request, run every CI step locally. A release is done when CI is green, it is
   independently reviewed, and the maintainer has reviewed it on localhost or the beta link;
   **real-hardware validation does not gate a merge**. Ask before opening a pull request. Never
   commit to `main`, never merge, never force-push a pushed branch; delete branches that no longer
   serve once their work is merged.
2. **No code without a spec.** Implementation follows a spec in `specs/NNNN-*/` (new specs start at
   0083; template: [`docs/process/templates/spec.md`](docs/process/templates/spec.md)), approved as
   part of the milestone plan. Approved milestone plans live in
   [`docs/product/plans/`](docs/product/plans/).
3. **Scientific honesty.** Nothing may contradict
   [`docs/science/THEORETICAL-FOUNDATION.md`](docs/science/THEORETICAL-FOUNDATION.md). Single-SiPM
   devices measure a **charged-particle / MIP-type rate** — never call individual events "muons".
   Muon language is valid only for aggregate inference or coincidence-mode hardware. The brand name
   "MuonHub" is not a measurement label.
4. **Data integrity (ADR-006 — the maintainer's rule).** Filtering, calibrating, discriminating, and
   classifying are allowed and important, and are applied **on top of stored data**. It is
   **forbidden to overwrite data and store it in an altered form as if it were pure.** Storing a
   filtered dataset is allowed only as an explicit, labelled setting whose calibration the user
   defines. Raw data is immutable; derived data carries its provenance (which raw data, which recipe
   version). Per-minute records are written only for **complete minutes** (partial first/last minutes
   are discarded, as in v5). Intensive quantities are **time-averages, never sums**; counts are events
   per minute with their covered live time; cumulative device counters are stored as increments;
   statistical uncertainties come from raw counts (√N); a gap or an absent quantity is never
   recorded as zero. Validate every boundary with `zod`.
5. **Free tier only (ADR-005).** MuonHub runs on the Firebase Spark (no-cost) plan indefinitely: no
   paid services, no credit cards, no Cloudflare. Design against the quotas (100 simultaneous RTDB
   connections, 10 GB/month RTDB download, 1 GB RTDB storage, Firestore daily operation limits,
   Hosting transfer). Never spread load across several projects to exceed limits — Google's terms
   forbid it.
6. **Provider boundary.** Backend SDKs (Firebase client/admin) are used only inside
   `packages/data-provider`. Apps and services go through its interfaces.
7. **Security baseline (ADR-009).** Deny by default; validate every field; rights change only through
   authorized flows (an owner can share or transfer ownership, with a notice to the recipient;
   nobody grants themselves rights); public data only through dedicated projections without personal data; negative tests with
   real client identities, including anonymous reads; no admin keys on agent machines; safe error
   messages.
8. **English everywhere** for new content: code, comments, commits, docs, i18n keys (English is the
   UI source locale; es and pt-BR are translations). `docs/archive/` keeps historical documents as
   they were.
9. **Documentation is part of done.** A change that alters behavior, structure, or policy updates its
   documentation in the same PR:

   | If your change touches… | Update in the same PR |
   |---|---|
   | User-visible behavior | the relevant `docs/` page · `docs/user-manual/` · spec status · change note |
   | Architecture, packages, stack | `docs/architecture/` · README structure/stack · `CLAUDE.md` commands |
   | Data contracts or schema | the data-model document of the current milestone · migration notes |
   | Physics or scientific wording | `docs/science/THEORETICAL-FOUNDATION.md` (physicist-persona review) |
   | UI / design | conformance with `docs/design/identity.md` · the page's file in `docs/design/pages/` · screenshots in the PR |
   | Process or agent policy | `AGENTS.md`, `CLAUDE.md`, `docs/process/` — they must never drift |
   | Decisions | a new or amended ADR in `docs/decisions/` |
   | Anything a user notices | a line in `changes/<branch short name>.md` |

10. **Commit and PR style.** State what the change delivers, for a reader of the history; never narrate
    the process or frame a change as a reaction to review. **Commits and pull requests never carry
    AI or tool attribution** (no `Co-Authored-By:` trailer naming a model, no "Generated with Claude
    Code"). See [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Where things are

| Need | Go to |
|---|---|
| The whole system and its parts | [`docs/architecture/SYSTEM.md`](docs/architecture/SYSTEM.md) |
| Vision, roadmap, backlog, public site plan | [`docs/product/`](docs/product/) |
| Decisions (ADRs, historical D1–D46 log) | [`docs/decisions/`](docs/decisions/) |
| Architecture | [`docs/architecture/`](docs/architecture/) |
| Physics, serial formats, research notes | [`docs/science/`](docs/science/) |
| Environments, Firebase setup, remote access | [`docs/operations/`](docs/operations/) |
| Workflow, templates, engineering standards | [`docs/process/`](docs/process/) |
| Design: visual language, pages, criteria (read before any screen) | [`docs/design/`](docs/design/README.md) |
| Audits and session records | [`docs/audit/`](docs/audit/) |
| Historical planning, first-attempt docs, v5 reference | [`docs/archive/`](docs/archive/) |

---

## Keys and secrets

`private/` is git-ignored. It holds service-account keys and private operational notes. **Never**
commit, print, or paste its contents; read a key only to use it, and only for actions the maintainer
authorised. Production reads of a live project require explicit maintainer authorisation. Public
configuration shapes live in `.env.example` (never real values).

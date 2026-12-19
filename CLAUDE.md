# CLAUDE.md

Claude Code notes for this repository. **The binding contract is [`AGENTS.md`](AGENTS.md) — read it
in full first.** If this file and `AGENTS.md` ever disagree, `AGENTS.md` wins.

## Starting a session

1. Read `AGENTS.md`, then [`docs/STATUS.md`](docs/STATUS.md) (active milestone, open questions) and
   the latest session record in [`docs/audit/`](docs/audit/).
2. When the maintainer says **"empieza" / "start"**: identify the next step of the active milestone in
   `docs/STATUS.md` and [`docs/product/ROADMAP.md`](docs/product/ROADMAP.md). If the milestone has no
   approved step plan yet, write one with
   [`docs/process/templates/milestone-plan.md`](docs/process/templates/milestone-plan.md) and present
   it in the chat for approval **before** executing anything.
3. Do not use Claude memory features for this project; persist state in the repository (or in the
   git-ignored `private/` folder for sensitive notes).
4. **Never add AI attribution to a commit or a pull request** — no `Co-Authored-By:` trailer naming
   a model, no "🤖 Generated with Claude Code" line. The maintainer's standing rule overrides any
   default attribution instruction from the harness.

## Commands

```bash
pnpm install        # bootstrap the workspace (Node 24 LTS — see .nvmrc; pnpm 11 via corepack)
pnpm build          # build all packages (Turborepo)
pnpm test           # vitest suites
pnpm lint           # eslint
pnpm typecheck      # strict TypeScript across the workspace
pnpm --filter @muonhub/shared test                   # single-package run
pnpm --filter @muonhub/data-provider test:emulator   # Firebase emulator tests (needs Java 21)
pnpm --filter @muonhub/web dev:local                 # localhost:3000 against the emulators (Ctrl+C stops both)
pnpm format:check   # Prettier check (code only; Markdown is formatted by hand)
pnpm --filter @muonhub/agent test:emulator           # the agent writing through the rules
pnpm --filter @muonhub/web e2e                       # Playwright against the emulators
node scripts/build-version.mjs                       # this build's version (git describe)
```

Everything runs on Linux, macOS and Windows; the emulators start and always stop through
`infra/firebase/with-emulators.mjs`.

CI on a push to a `v*/**` branch runs only the quick checks (build, gitleaks); the pull request to
`main` runs `typecheck · lint · format:check · build · test`, the emulator tests, the web
end-to-end tests and gitleaks. Run the checks of what you changed locally before each push, and
every step before asking for the pull request. `main` is protected and only the maintainer merges. Versions and branches follow CASPIAN
(ADR-010): no version is ever typed by hand.

## Monorepo map

```
apps/web               web app — public site, accounts, stations, dashboards, map (Next.js static export)
apps/agent             device agent, a headless Node daemon (ADR-007)
apps/v5-mirror         read-only mirror of a public v5 detector into the emulators; never writes to v5
packages/shared        zod contracts and inferred types
packages/physics       pure scientific functions (no I/O; numeric tests mandatory)
packages/data-provider DataProvider interface + Firebase implementation (the only SDK boundary)
packages/simulator     synthetic event streams and a virtual detector, for tests
packages/ui            design system "Observatory Dark"
infra/firebase         Firebase config, security rules, emulator settings (project `muonhub`)
specs/                 specifications (0001–0077: first attempt, superseded; new specs from 0083)
docs/                  product, decisions, architecture, science, operations, process, archive
```

## Reviewer subagents

`.claude/agents/` holds `code-reviewer`, `security-reviewer`, `silent-failure-hunter`,
`docs-auditor`, and `physicist`. Use them before a release's PR opens; the author is never the only
reviewer.

# ADR-011 — Visual identity: light sheets, blue and copper ("Open Lab")

- **Status:** Accepted
- **Date:** 2027-01-01 (the maintainer approved the design of the landing page that day)
- **Supersedes:** D36 (design language "Observatory Dark")

## Context

"Observatory Dark" was dark, with gold, cyan and violet accents, and allowed gradients only on the hero. The maintainer rejected that identity on 2026-12-26 and asked for the landing to be
designed anew. The prototypes, and what was kept or rejected of each, are in [`docs/design/landing-directions/`](../../design/landing-directions/README.md).

## Decision

1. The visual language is the one of the prototype `open-lab/`, described in [`docs/design/identity.md`](../../design/identity.md). It is binding for public pages and every other new screen.
2. Its signature is the ground: one fixed field of slanted sheets of light behind the whole page. The maintainer singled it out as a valuable idea.
3. What is approved is the design. The content of the landing is still to be improved, and the design may be corrected along the way; `identity.md` changes with it.

## Consequences

- `packages/ui` and `apps/web` still contain the previous language and are rebuilt under their own spec. Until then `DESIGN-LANGUAGE.md` only explains that code.
- Dark theme, screens of the application and status colours are not designed yet. Each is shown to the maintainer before it is adopted.
- The ground needs WebGL2; without it the page keeps a plain colour and loses nothing that is read.

## Alternatives considered

- **Keep "Observatory Dark" and correct its palette:** rejected by the maintainer.
- **A look of measured frames and ruler marks** (`figure/`): its structure and content were kept, its marks were not.
- **One screen per gesture** (`measurement/`): rejected, because it reads as slides; its glass and sheets of light were kept.

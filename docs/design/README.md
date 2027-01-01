# MuonHub design

What MuonHub looks like, and why. Anyone who makes a public page or any other screen reads this first.

**State (2027-01-01):** the maintainer approved the visual design of the landing page. Its words and the information it chooses are still being improved.

Read in this order:

1. [`../product/VISION.md`](../product/VISION.md): what MuonHub is and for whom. The design starts from it.
2. [`identity.md`](identity.md): **the visual language, binding for every new screen.** The ground of light sheets, colour, glass, type, movement, data.
3. [`pages/`](pages/): the page you work on. So far, [`pages/landing.md`](pages/landing.md).
4. [`criteria.md`](criteria.md): how to judge a screen before showing it.

See it move: `node docs/design/landing-directions/serve.mjs`, then http://127.0.0.1:8765/open-lab/. The approved prototype is
[`landing-directions/open-lab/`](landing-directions/open-lab/README.md); the decision is [ADR-011](../decisions/adr/011-visual-identity-open-lab.md).

| Also here | What it is |
|---|---|
| [`landing-directions/`](landing-directions/README.md) | Every prototype that led to this one, and what was kept or rejected of each |
| [`DESIGN-LANGUAGE.md`](DESIGN-LANGUAGE.md) | "Observatory Dark", the previous language. Replaced; it only explains what `packages/ui` and `apps/web` still contain until they are rebuilt |
| [`LANDING-CONCEPT.md`](LANDING-CONCEPT.md) | The concept of the previous landing. Replaced |

A new page gets its own file in `pages/`. When something approved changes, the file that describes it changes in the same commit.

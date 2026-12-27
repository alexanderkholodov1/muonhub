# Landing directions

Working prototypes of the public landing page. They replace nothing yet: the maintainer picks or corrects one before
anything reaches `apps/web`.

## Round 2

Each one starts from an idea of what MuonHub is, and everything on the page serves it.

| | What MuonHub is | Main gesture |
|---|---|---|
| [`instrument/`](instrument/README.md) | Many small detectors, one instrument the size of the Earth | join detectors until the storm appears |
| [`trace/`](trace/README.md) | One unbroken line from the particle to the result | follow the line, then pull it back |
| [`table/`](table/README.md) | One laboratory table with room for any instrument | set instruments down, side by side |

`shared/kit.js` holds the simulated live count and small helpers. `vendor/` holds the parts of three.js they use
(MIT) and the land outlines (Natural Earth, public domain).

## Round 1

Kept to compare; none was chosen: [`knots/`](knots/README.md), [`fall/`](fall/README.md),
[`plastic/`](plastic/README.md).

See them: `node docs/design/landing-directions/serve.mjs`, then http://127.0.0.1:8765/. No build and no network needed.

All live numbers are simulated and labelled so. Links to pages of the full site only say where they would go. Left for
after the choice: the second theme, translations, and every device beyond a laptop and a phone.

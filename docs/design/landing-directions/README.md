# Landing directions

Working prototypes of the public landing page. **The design of [`open-lab/`](open-lab/README.md) was approved on 2027-01-01;**
it is described in [`../identity.md`](../identity.md) and [`../pages/landing.md`](../pages/landing.md). The others are kept as history.

## Round 7, approved

[`open-lab/`](open-lab/README.md), Open Lab: the body of The Live Figure (round 3), which the maintainer prefers, with what was right in round 6: glass, sheets of light and no ruler marks.
The maintainer approved its design; its content is still to be improved.

## Round 6

Rejected, for its animations and because it read as slides; its glass and its figures without rulers were kept in round 7.

One proposal, whole: [`measurement/`](measurement/README.md), An open laboratory for cosmic rays. Six screens on one continuous ground: what MuonHub is,
how it works, what it detects, the first station live, working with the data, and connecting yours. MuonHub is international: the detector in Quito is its first station, not its subject.

## Round 5

One proposal, whole: [`ecosystem/`](ecosystem/README.md), One Ecosystem. It keeps the skeleton of The Live Figure and adds depth, analyses that run on the
real record, and the ecosystem: particles, air, magnetic field and earthquakes over the same 46 days.

## Round 4

[`alive/`](alive/README.md) and [`lab/`](lab/README.md), two steps on the way. The detector's screen in `alive/detector/` is used by round 5.

## Round 3

One proposal, whole, with real content: [`figure/`](figure/README.md), The Live Figure. The first screen is what the detector
in Quito is recording now, beside the Earth. Its README says what is real, calculated and illustrative.

It reads the detector over the network. Without network it shows recorded data and says so.

## Round 2

None was chosen.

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

See them: `node docs/design/landing-directions/serve.mjs`, then http://127.0.0.1:8765/. No build is needed.

In rounds 1 and 2 all live numbers are simulated and labelled so. Links to pages of the full site only say where they would go. Left for
after the choice: the second theme, translations, and every device beyond a laptop and a phone.

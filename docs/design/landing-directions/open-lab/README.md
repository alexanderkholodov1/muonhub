# Open Lab

**The approved design of the landing (2027-01-01).** Its content is still to be improved. What it means for every page: [`identity.md`](../../identity.md); this page, part by part:
[`pages/landing.md`](../../pages/landing.md).

The body is the one of [`figure/`](../figure/README.md), the landing the maintainer prefers; over it goes what was right in
[`measurement/`](../measurement/README.md): glass, sheets of light, figures without ruler marks, and how it works told before what it detects. Both stay as they were.

It is a web page, not a deck: it scrolls as any page does, over one light ground that never cuts. The dark parts (the sky, the detector's screen) and the map are rounded windows in it.

| Part | What the reader finds | Comes from |
|---|---|---|
| What it is | the Earth, the line to Quito and the last minute, under glass | `figure/`, glass of `measurement/` |
| How it works | connect, keep, study, share; each opens its own view, with real detections | `measurement/`, rebuilt as one block |
| What it detects | a shower of fine tracks; one kind of particle at a time | idea of `figure/`, drawn new |
| Live | the last hour with its number explained, and the detector's whole screen | `figure/`; screen of `alive/` |
| Research | 46 days joined by minute, hour and day; a question still open | `figure/` |
| Open data | the recordings of 2026, licence, code and citation | `figure/` |
| Connect yours | the map: choose a place and see what would reach it | `figure/` |

## Light, glass and movement

- **Ground** (`ground.js`): one fixed canvas of sheets, moved a little by the scroll.
- **Glass** (`style.css`, `earth.js`): only over something worth seeing through it: the Earth, the sky, the map and the bar. What is read at length sits on paper, nearly opaque.
- **Movement:** nothing takes the wheel, nothing snaps and nothing waits invisible for its turn. The Earth turns with the scroll, a ring marks each detection when it happens, the front of the shower comes down to the detector, and the rest answers the reader. It all rests with "reduce motion".

## What is real, calculated and illustrative

- **Real:** the live detector (read-only, public), its days on record and the other recordings. Without the network the page shows a recorded hour and says so.
- **Calculated:** the band expected from the air pressure (published values) and the least energy a cosmic ray needs at each place of the map.
- **Illustrative:** the shower (its width is not to scale) and the choice of who sees a station.

Sources and licences are those of `figure/`. This folder reads its data, relief and fonts, the figures and the feed of `measurement/`, and the detector's screen of `alive/`.

## Left for after the approval

The menu on phones and the rest of their polish, dark theme, Spanish, other browsers, measured contrast, screen readers and automated tests. Buttons to pages that do not exist yet say so.

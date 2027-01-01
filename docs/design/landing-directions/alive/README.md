# The Sky Through You

The first stretch of the landing, made after his verdict on round 3 (2026-12-30): a page with life and depth, where every part belongs
to one narrative. `../figure/` stays as it was; the other sections come after his answer.

## The narrative
**Something passes through you all the time and you do not feel it. An instrument does. Many of them, together, let us see what no eye can.**

| Screen | Idea it must leave | Seen first | What carries it | Hands over to |
|---|---|---|---|---|
| Sky | It is happening now, to me | "through you" and a count that grows while you are here | dark sky over the real Earth, a thread of light for each real detection | "you feel nothing": who does? |
| Instrument | A real instrument writes it down, now | the detector's own screen, live, in 5m | the screen rises out of the dark and lights what is around it; two words of the text light their marks on it | counting: what for? |
| Mountain | Counting enough of them shows the inside of a mountain | the volcano, and the opening inside it | the visitor's pointer is the lens, and the weeks of counting are theirs to move | storms on the Sun, a first real measurement: join |

## The language
- **The light.** One continuous light goes down the page, from the night above the air to the paper of a report. Its colour belongs to the place
  on the page, so the text is always readable and scrolling drags no animation. Over it, one quiet phenomenon: veils of light, as of an aurora,
  that lean around the pointer and answer a press. They fade where there is text and nearly vanish where there is work.
- **Voices.** Archivo from its thinnest to its widest: the shout, the aside, the explanation, the figure, the note. No two say things in the same tone.
- **Colours.** Blue leads and copper answers, as in round 3. The detector keeps the colours of version 5.

## The detector module (`detector/`)
`mount(element, source, { range })`. It is the screen of version 5: the same charts, colours, ranges, chart types and live bars over the minutes in 5m.
Profiles, settings and sign-in are not here: they belong to the platform. Two labels changed, because the originals named something else:
"Muons/min" is a count of coincidences, and "Dead Time %" is the mean dead time of one detection in seconds (`docs/archive/v5/parity.md`).
Sources: `live` (a public v5 profile, read-only), `recorded` and `synthetic`. Alone at `detector/`, with `?source=live|recorded|synthetic`.

## Real, calculated, illustrative
- **Real:** every detection, minute and hour (`data/recent.json`, `data/history.json`, by `source/capture.mjs`); the position of the Sun; the shape
  of Cotopaxi (`source/volcano.py`, [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/): SRTM and others).
- **Calculated:** the rock along each line of sight, and how many muons cross it, with an approximate law of their energies.
- **Illustrative, and said so on the page:** the directions of arrival, the opening inside the volcano, the weeks of counting.

Chart.js 4.4.1 and its date adapter (MIT) are the ones version 5 uses.

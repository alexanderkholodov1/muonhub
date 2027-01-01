# One Ecosystem

Round 5. The skeleton is that of [`../figure/`](../figure/README.md), found the most complete and appropriate; what it lacked was depth, a thread and
the ecosystem itself. The earlier pages are kept as they were.

**In one sentence:** MuonHub is an open laboratory where instruments, data and people form one scientific ecosystem.
**For whom:** people who know no physics, and physicists and researchers anywhere. **At first sight:** a scientific tool, open, measuring now.

## The narrative
| Screen | What the visitor understands | What it leaves open | What answers them |
| --- | --- | --- | --- |
| An open laboratory for cosmic rays | What it is, and that it is recording | What is it counting? | read any pulse; turn the Earth |
| From the sky to a number | How a cosmic ray becomes one row of data | What does the instrument show? | the latest row changes |
| The detector, right now | Everything it writes down (the v5 screen) | Can I trust one number? | every control of v5 |
| One minute is never exact | Every value has its uncertainty, and time reduces it | What can I do with the record? | minute, hour, day |
| Study it without changing it | Analyses are views; the original stays | And beside other data? | four analyses that run here |
| One ecosystem, one clock | Many instruments over the same hours | What can that reach? | one line through every sheet; three moments |
| A steady count sees through rock | A real change says something about the world | Is everything known? | the lens; the weeks |
| A question open to you | The record holds something unexplained | Can I have the data? | the file |
| Everything recorded stays open | Data, code and citation | What would my place add? | download, open, cite |
| What would yours add? | Each place sees other cosmic rays | How do I join? | any point of the map |
| The next can be yours | Three steps | | |

## How it is made
- **Light** (`light.js`): one field for the whole page, read through one ramp from paper to night. It is height above the ground: the page starts in space,
  comes down to the laboratory and goes up again, and where light and dark meet there is a curved horizon. Each section keeps its finished picture, so
  scrolling waits for nothing. On the screens where people read and work it moves only with the pointer.
- **Depth without tricks:** the sheets (`clock.js`) face the reader and share one scale of time, so an hour is one straight line; edges, light and order make the distance.
- **Never empty:** the page opens with the last recorded hour, labelled so, and changes to the live record when the detector answers (`feed.js`).
- **Colours:** blue leads; copper marks what arrives now, what is chosen and what is calculated.

## Real, calculated, illustrative
- **Real:** the detector at USFQ, live; its 46 days; its air pressure and temperature; the Kp index (GFZ Potsdam, CC BY 4.0) and the earthquakes
  (USGS, public domain) of the same days, by `source/clock.py`; the relief; the shape of Cotopaxi; the position of the Sun.
- **Calculated, and said so:** the correction for dead time, the curve of pure chance, the band expected from the pressure, the cutoff rigidity, the count inside the volcano (10 m², cells of 8 mrad, 1.4 muons per m², second and steradian from open sky that low; approximate).
- **Illustrative, and said so:** the shower, the shape of the pulse, the opening inside the volcano. The directions of the detections on the Earth are illustrative too.

Pages that do not exist yet only say where they would go. Left for after the choice: the dark theme and the translations.

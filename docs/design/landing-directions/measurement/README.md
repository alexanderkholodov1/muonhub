# The Life of a Measurement

One proposal, whole. Any detector, anywhere, becomes science that anyone can check: the page follows a measurement, not a place. It starts from
[`figure/`](../figure/README.md), which stays as it was.

| # | Screen | What the reader does |
|---|---|---|
| 1 | An open laboratory: the Earth, and the first station's last minute on a pane of glass | turns the Earth; sees a ring at the station for each detection, at its own moment |
| 2 | From the sky to a number | watches a particle travel to its row, or chooses a step |
| 3 | The detector, live | uses its whole screen, as in the previous version of the platform |
| 4 | Count longer, see finer | sees minutes become hours and days, then chooses the scale and reads any point |
| 5 | Work with the data | asks four questions of the original, over the days they choose, and downloads the result with its steps |
| 6 | What others have found: a solar storm, a volcano, a pyramid | chooses a case, reads any hour, height or direction |
| 7 | What would your detector add? | chooses any place on the map |

Published results come late and say first that other teams made them: MuonHub is the tool, not those discoveries.

## Light, glass and movement

- **Grounds** (`ground.js`): one wide form and one ramp of colour for each screen. It flows, answers the pointer and moves with the scroll; it gives way to a calm tone where one reads.
- **Glass** (`style.css`, `earth.js`): the pane over the Earth is refracted by the Earth's own shader. A CSS background filter there made the first screen several times slower on
  an Intel Iris Xe; only the bar uses one.
- **Movement** (`motion.js`): a lens slides to what is chosen; a screen that changes scale or question plays it once when reached, and stops as soon as the reader acts;
  the path from the sky to a number repeats while it is seen. Screens come forward
  with the scroll. Nothing starts from an empty picture, and all of it rests with "reduce motion".
- **Figures** (`figure.js`): labels, a base line and faint levels. No ruler marks, boxes or ruled paper anywhere.

## What is real, calculated and illustrative

- **Real:** the live detector (read-only, public), its 46 days, the six recordings, and the storm of June 2015 from the open data of the Pierre Auger Observatory.
- **Calculated here:** the muons through the pyramid (`physics.js`, from its published measures, with simulated chance;
  the effect of the space is set so that the excess matches the published 5 to 13 %), the rock of Stromboli along level lines
  (`source/stromboli.py`, from its relief), and every answer of the workbench.
- **Approximate:** where the space lies in the pyramid and where the less dense zone lies in the volcano.
- **Illustrative:** the shower and the pulse.

## Sources and licences

- `data/storm.json`: Pierre Auger Collaboration, Open Data, DOI 10.5281/zenodo.10488964, adapted by `source/storm.py`. **CC BY-SA 4.0**, unlike the rest.
- Pyramid: Morishima et al., Nature 552, 386 (2017). Volcano: Tioukov et al., Scientific Reports 9, 6695 (2019), CC BY 4.0. Nothing is copied from their figures.
- `img/stromboli.png`: from Terrain Tiles (EU-DEM, SRTM and others). `img/detector.webp`: a photograph of the project.
- Relief, cutoff map, recordings and fonts are read from `../figure/`; the chart library and the recorded detector from `../alive/`.

## Left for after the choice

Phones, dark theme, Spanish, other browsers and automated tests. Buttons to pages that do not exist yet say so.

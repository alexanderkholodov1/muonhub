# An open laboratory for cosmic rays

One proposal, whole, in six screens on one continuous ground. It says what MuonHub is before how it works, and how it works before what it detects.
It starts from [`figure/`](../figure/README.md), which stays as it was. The folder keeps the name of the earlier idea, The Life of a Measurement.

| # | Screen | What the reader does |
|---|---|---|
| 1 | What it is: an open laboratory, with the Earth and the first station's last minute | turns the Earth; sees each detection leave the station at its own moment |
| 2 | How it works: connect, keep, study, share | follows real detections along the four; filters the analysis while the original stays whole; chooses who sees it |
| 3 | What it detects: cosmic rays, from the sky to the detector | moves where the cosmic ray comes from; clicks for another |
| 4 | The first station, live | uses its whole screen, as in the previous version of the platform |
| 5 | Ask the data | asks three questions over the days they choose; downloads the result with its steps; opens what others have seen |
| 6 | Connect yours | touches the Earth where their detector would be |

Published results open on request, and say first that other teams made them: MuonHub is the tool, not those discoveries.

## Light, glass and movement

- **Ground** (`ground.js`): one fixed canvas of layered sheets for the whole page. Its colours and forms pass from one screen to the next with the scroll, always through blue.
- **Glass** (`style.css`, `earth.js`): the pane over the Earth is refracted by the Earth's own shader. The bar is nearly opaque and has no background filter: one there is computed again on every frame.
- **Movement** (`motion.js`): on a wide window one gesture of the wheel or trackpad moves one whole screen (a list inside the page takes the wheel only after a click in it); keys, touch and the scroll bar rest on whole screens by CSS snap. The passage effects
  are switched off while the page rests. The movement of a screen plays each time it is reached and stops when the reader acts. All of it rests with "reduce motion".
- **Figures** (`figure.js`): labels, a base line and faint levels. No ruler marks, boxes or ruled paper anywhere.

## What is real, calculated and illustrative

- **Real:** the live detector (read-only, public), its days on record, the other recordings, and the storm of June 2015 from the open data of the Pierre Auger Observatory.
- **Calculated here:** the muons through the pyramid (`physics.js`, from its published measures, with simulated chance;
  the effect of the space is set so that the excess matches the published 5 to 13 %), the rock of Stromboli along level lines
  (`source/stromboli.py`, from its relief), and every answer of the workbench.
- **Approximate:** where the space lies in the pyramid and where the less dense zone lies in the volcano.
- **Illustrative:** the shower, the pulse, and who receives the data in "Share".

## Sources and licences

- `data/storm.json`: Pierre Auger Collaboration, Open Data, DOI 10.5281/zenodo.10488964, adapted by `source/storm.py`. **CC BY-SA 4.0**, unlike the rest.
- Pyramid: Morishima et al., Nature 552, 386 (2017). Volcano: Tioukov et al., Scientific Reports 9, 6695 (2019), CC BY 4.0. Nothing is copied from their figures.
- `img/stromboli.png`: from Terrain Tiles (EU-DEM, SRTM and others). `img/detector.webp`: a photograph of the project.
- Relief, cutoff map, recordings and fonts are read from `../figure/`; the chart library and the recorded detector from `../alive/`.

## Left for after the choice

Phones, dark theme, Spanish, other browsers and automated tests. Buttons to pages that do not exist yet say so.

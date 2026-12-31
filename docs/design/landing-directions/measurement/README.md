# The Life of a Measurement

One proposal, whole. Any detector, anywhere, becomes science that anyone can check: the page follows a measurement, not a place. It starts from
[`figure/`](../figure/README.md), which stays as it was.

| # | Screen | What the reader does |
|---|---|---|
| 1 | An open laboratory: the Earth and the last minute of the first station | turns the Earth |
| 2 | What counting has revealed: a pyramid, a volcano, a solar storm | chooses a case, reads any direction, height or hour |
| 3 | From the sky to a number | scrolls: the front of the shower, the pulse and its row follow |
| 4 | The detector, live | uses its whole screen, as in the previous version of the platform |
| 5 | Count longer, see finer | goes from the last hour to 46 days, and reads any point |
| 6 | Work with the data | asks four questions of the original, over the days they choose, and downloads the result with its steps |
| 7 | What would your detector add? | chooses any place on the map |

## What is real, calculated and illustrative

- **Real:** the live detector (read-only, public), its 46 days, the six recordings, and the storm of June 2015 from the open data of the Pierre Auger Observatory.
- **Calculated here:** the muons through the pyramid (`physics.js`, from its published measures, with simulated chance;
  the effect of the space is set so that the excess matches the published 5 to 13 %), the rock of Stromboli along level lines
  (`source/stromboli.py`, from its relief), and every answer of the workbench.
- **Approximate:** where the space lies in the pyramid and where the less dense zone lies in the volcano.
- **Illustrative:** the shower, the pulse and the directions of the detections on the Earth.

## Sources and licences

- `data/storm.json`: Pierre Auger Collaboration, Open Data, DOI 10.5281/zenodo.10488964, adapted by `source/storm.py`. **CC BY-SA 4.0**, unlike the rest.
- Pyramid: Morishima et al., Nature 552, 386 (2017). Volcano: Tioukov et al., Scientific Reports 9, 6695 (2019), CC BY 4.0. Nothing is copied from their figures.
- `img/stromboli.png`: from Terrain Tiles (EU-DEM, SRTM and others). `img/detector.webp`: a photograph of the project.
- Relief, cutoff map, recordings and fonts are read from `../figure/`; the chart library and the recorded detector from `../alive/`.

## Left for after the choice

Phones, dark theme, Spanish, other browsers and automated tests. Buttons to pages that do not exist yet say so.

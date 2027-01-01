# The Live Figure

**Idea:** MuonHub is an open laboratory, so its page is a figure that is measuring right now. What a visitor sees first is
what the detector in Quito is recording, with everything needed to trust it: value, uncertainty, unit, time, place and state.

## The language
- **Frame:** every picture has a measured frame with ticks turned inwards on its four sides, as in physics papers. The page's bar is one too.
- **Marks:** a filled dot with its bar is recorded; an open square is corrected; a dashed line is calculated or illustrative.
- **Colours:** blue `#154a8c` leads (what has been recorded, the depth of the sea); copper `#b05a26` answers in small amounts (what arrives
  now, the Andes). Both come from the relief of the Earth on the first screen. Ground: near white and `#0b2a55`.
- **Type:** Archivo (SIL OFL, `fonts/`), wide for titles, normal for text and scales.
- **The Earth** is the only three-dimensional object. It says where the station is, where the Sun is now, and when a detection arrives.

## What is real
- **Live:** the detector at USFQ, from the public v5 record, read-only (`feed.js`): 60 minutes and 240 detections at first, then only what is new,
  every ten seconds, and only while the page is seen. If it stops or cannot be reached, the page shows recorded data and says so.
- **Recorded:** `data/record.json`, `data/minutes.bin`, `data/usfq-hourly.csv`, `data/all-hourly.csv`, made by `source/bake.py` from the public v5 recordings. Nothing is corrected.
- **Calculated:** the cutoff rigidity (`data/cutoff.json`, `source/cutoff_grid.py`, IGRF-14, a quiet day, every five degrees, interpolated between them);
  the correction for dead time, from what the detector reports (not yet verified); the expected effect of the pressure; the position of the Sun.
- **Ground:** relief and the section of Ecuador, `source/relief.py` and `source/profile.py`, from
  [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/): ETOPO1 (NOAA), SRTM and GMTED2010 (USGS) and others.
- **Illustrative, and said so on the page:** the directions of arrival, the shower, the shape of the pulse, the 3 % line.

A physicist's review of the text is applied. Open: the counts do not follow the air pressure, which the page asks about; and their scatter
suggests less dead time than the detector reports.

Only one station exists today. No other is drawn as if it did.

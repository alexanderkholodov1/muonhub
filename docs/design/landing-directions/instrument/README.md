# One Instrument

**Idea:** many small detectors, joined, are one instrument the size of the Earth. Alone, a detector hears mostly
chance; together they show what none of them can. That is why MuonHub exists.

The Earth is set in the dial of a circular chart recorder, and the whole page is read on that dial: ten days of counts,
the magnetic threshold of each place, five detectors brought to one scale, a piece of the record with its citation.

- **For someone new:** move one control and a storm on the Sun appears out of the noise.
- **For a physicist:** the noise is Poisson and falls as 1/√n; each correction is separate; the cutoff is traced.
- **Colours:** blue `#14a5e3`, magenta `#e6006f`, on white enamel. **Type:** Geologica (SIL OFL, `fonts/`).
- **Simulated:** every count (`record.js`). All detectors see the same 2.5% drop, a simplification stated in the code.
- **Calculated:** `cutoff.js`, every ten degrees, by `source/cutoff_grid.py` with the field and rules of
  `tools/analysis/cutoff.py` (IGRF-14, internal field, quiet day); between points it is interpolated.

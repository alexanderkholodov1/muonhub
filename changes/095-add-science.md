# Science toolkit (spec 0095)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- Compare (`/app/compare`): two or more streams (raw or stored views) aligned on common bins with
  live-time-weighted rates (a missing bin is left out, never zero); rate, per-area or relative
  normalization; overlay, ratio, difference, scatter, Bland–Altman, diurnal and rolling-correlation
  charts; Pearson and Spearman with effective-sample-size p-values, lag and χ² shape test;
  parameter card with CSV, JSON and PNG export.
- Coincidences (`/app/coincidences`): live window, local files or a synthetic stacked pair; roles
  (required, any of, veto) and offsets; window scan with observed, accidental and net counts and
  the plateau; delay histograms that propose the offset.
- Assembly editor on the station page (positions, tilt, side view, étendue and expected rates per
  stacked pair); device page (`/app/device?id=`) with geometry and a calibration manager
  (append-only versions, proposals from routines, locks).
- Stream dashboard: views side by side and new views from a recipe, labelled derived series on
  request, amplitude spectrum with MPV fit, data-quality statistics.
- Physics, contracts, data layer and rules for all of the above (recipes, views, derived series).

### Changed
- Calibration parameter source `suggested` is now `automatic`; a parameter may name its routine.

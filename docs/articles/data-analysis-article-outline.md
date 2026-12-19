# Data-analysis article — outline

> Status: outline (started 2026-12-19 from his list of 2026-12-09; caspian-kb `projects/muonhub/work/001`).
> The analyses are pre-registered here, before the data they use are inspected, so that the article reports
> what was planned and labels everything else as exploratory.

**Working title:** Charged-particle rates at 2.4 km and 12–13 GV: barometric, diurnal and space-weather
modulation measured with low-cost scintillators in Quito, Ecuador.

**Candidate venues (his choice):** Advances in Space Research, Journal of Geophysical Research: Space
Physics, Astroparticle Physics, Revista Mexicana de Física.

## 1. Introduction
- Ground-level cosmic-ray rates as a probe of the atmosphere and the heliosphere; equatorial high-cutoff
  sites are under-sampled (closest NMDB analogue: Mexico City).
- Contribution: a continuous, provenance-tracked dataset from Quito with honest uncertainties.

## 2. Site and instruments
- Station at ≈ 768 hPa mean pressure (≈ 2.4 km); geomagnetic cutoff ≈ 12–13 GV.
- Devices: CosmicWatch-class plastic scintillators with SiPMs (area, thickness, firmware); later stacked
  pairs for coincidence data.

## 3. Data and processing (all from MuonHub's derived layer, recipe versions cited)
- Complete minutes; live time per minute; quality cuts declared in advance (coverage, stalls, resets).
- Pressure reference P₀ = the station's own long-term mean over the fit span.

## 4. Pre-registered analyses
1. **Barometric coefficient β:** hourly bins, temperature covariate, autocorrelation-corrected σ_β;
   minimum span set by the requirement |β|/σ_β ≥ 3 (≈ 1–2 months for one 25 cm² device at ≈ 2.4 s⁻¹).
   Confounder: the 12-hour atmospheric tide locked to solar time.
2. **Diurnal and semidiurnal anisotropy** after the pressure correction, with harmonic fits and their
   uncertainties.
3. **Space weather:** Forbush decreases detected deterministically and compared with NMDB stations and
   NOAA SWPC / NASA DONKI catalogues; Kp/Dst as covariates.
4. **Inter-device comparison:** live-time and area normalization; χ² compatibility within Poisson.
5. **Coincidence data (when stacked devices run):** muon-dominated rate, accidental subtraction.
6. **Exploratory (labelled as such):** the seismic channel as a systematics monitor; any correlation with
   seismic activity follows the frozen protocol in MuonHub and is never framed as prediction.

## 5. Results (to be filled only after the spans above are complete)

## 6. Discussion
- Comparison with literature β values corrected for altitude and cutoff; what a low-cost network adds.

## 7. Data availability
- Dataset with a Zenodo DOI (CC BY 4.0), the recipe versions, and the code version that produced every
  figure.

# Technical article — outline

> Status: outline (started 2026-12-19 from his list of 2026-12-09, "empezar el esquema del paper técnico";
> caspian-kb `projects/muonhub/work/001`). Written in English; the venue and authorship are his decision.
> Every number below is a placeholder until it is measured on the released platform.

**Working title:** MuonHub: an open, free-tier platform for networks of low-cost cosmic-ray detectors,
with deterministic, provenance-tracked data from the serial port to the published dataset.

**Candidate venues (his choice):** Journal of Open Source Software (software paper), Physics Education or
American Journal of Physics (education-and-outreach angle), Journal of Instrumentation or Nuclear Instruments
and Methods A (instrumentation angle), Revista Mexicana de Física E (regional education).

## 1. Introduction
- Low-cost scintillator detectors (CosmicWatch class) spread through schools and universities; their data
  rarely leaves the laboratory, has no provenance, and is hard to compare between sites.
- The gap: no open platform that records continuously, corrects honestly (dead time, pressure), compares
  devices fairly (area, live time) and publishes citable data at no cost.
- Contribution: the MuonHub architecture, its data-integrity model, and its validation; first station at
  ≈ 2.4 km and ≈ 12–13 GV cutoff rigidity (Quito), a scientifically distinctive site.

## 2. Related work
- CosmicWatch (Axani et al.), its v2/v3X firmware and published uses.
- Networks and data portals: HiSPARC, NMDB, GMDN, LAGO, QuarkNet, EEE, CREDO; what each publishes and how.
- Prior versions: MuNRa (v1–v4) and MunHub (v5), what they taught (browser recording losing data on sleep,
  mean dead time labelled as a percentage, profiles that mixed device and data).

## 3. Requirements and design principles
- Data integrity: raw immutable → canonical (versioned parser) → derived (versioned recipe, provenance).
- Scientific honesty: charged-particle / MIP-type rate for single-SiPM devices; muon language only for
  coincidence or aggregate inference; complete minutes only; absent is never zero.
- Free tier only (Firebase Spark): the quotas as design constraints (100 connections, 10 GB/month).
- Bring Your Own Detector: declarative device types for event, multichannel and sampled instruments.

## 4. Architecture
- Agent (headless daemon): serial framing, parsing, minute aggregation, SQLite durable outbox, raw mirror,
  v5-compatible bridge, offline bundles. Figure: data path from the port to the cloud.
- Data layer: Firestore metadata, flat Realtime Database series, security rules with negative tests.
- Web platform: dashboards, comparison, coincidences, calibration, views; public live page within quotas.
- Extensions: muograph (event building, tracks, transmission) and seismometer (sampled features).

## 5. Physics in the pipeline
- Live time measured per minute: 60 s − Σ dᵢ from MuNRa's per-event dead time (≈ 9 % on the lab
  detector); σ(R) = √N / T_live.
- Barometric coefficient fitted with temperature as a covariate, autocorrelation-corrected σ_β, applied only
  at |β|/σ_β ≥ 3; equatorial semidiurnal pressure tide as a confounder.
- Amplitude spectrum from event-level amplitudes, MPV fit with uncertainty.
- Coincidences: window scan, accidentals 2·τc·R₁·R₂, delay histogram.

## 6. Validation
- Synthetic known-answer tests: the simulator plants rates, dips and coincidences; the analyses recover them
  (table of planted vs recovered with tolerances).
- Agent robustness: USB unplug, network cuts, reboots; cloud-vs-local reconciliation of minutes.
- Real detector: parallel run of v5 and v6 on the same port (through the agent's bridge); agreement of
  per-minute counts; long-run stability; measured live fraction.
- Quota use per station-month measured against the free tier.
- Muography software-only validation (declared error bounds, recovered transmission/opacity); seismic
  feature recomputation from local samples.

## 7. Results
- First months of the Quito station: rate, pressure correction, diurnal profile, spectrum.
- Comparison between devices of different area and between stations once more exist.

## 8. Discussion and limitations
- Single-SiPM limitations; clock precision across machines; free-tier ceilings and how the design scales.
- What the platform does not claim (no event-level muon identification, no earthquake prediction).

## 9. Availability
- Code (MIT), public data (CC BY 4.0) with a Zenodo DOI, `CITATION.cff`, documentation.

## Figures planned
1. Architecture from port to dataset. 2. Data layers and provenance. 3. Minute record with live time.
4. Barometric fit with residuals. 5. Known-answer validation table. 6. Dashboard and comparison screenshots.

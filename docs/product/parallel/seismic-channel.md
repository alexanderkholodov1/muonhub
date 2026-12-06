# Parallel project — Seismic channel

> Status: **parked** (maintainer, 2026-12-05): a parallel project inside MuonHub, advanced later and
> only when the maintainer says so. Until then the work is perfecting what exists
> ([`../ROADMAP.md`](../ROADMAP.md)). Items: [`../BACKLOG.md`](../BACKLOG.md#m5--seismic-channel).
> Below: the plan as approved on 2026-11-06 for milestone M5, kept as the starting point.

## Plan of 2026-11-06

**Goal:** the seismic sensor, identified from its output, is defined as a sampled device type; raw
samples stay on the agent machine and only per-minute features and an event catalogue reach the
cloud; the seismometer also serves as a systematics channel for the particle detectors; an
exploratory correlation analysis with a pre-registered protocol and controls — never presented as
earthquake prediction.

**Validation before the PR opens:** the real sensor beside the CosmicWatch for 72 hours as an
acquisition and systematics test — the cloud features recomputed independently from the local
samples with a versioned recipe, complete-minute coverage with every gap explained, and the
correlation protocol committed and checked on synthetic data before any correlation result is
inspected. A positive correlation is not a pass condition.

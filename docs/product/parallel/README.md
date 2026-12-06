# Parallel projects

Research projects inside MuonHub that run beside the main platform. They are **parked**: advanced
later, and only when the maintainer says so (decision of 2026-12-05, ADR-010).

| Project | What it is | Plan |
|---|---|---|
| Seismic channel | A seismic sensor as a sampled device type: per-minute features in the cloud, a systematics channel for the particle detectors, a pre-registered exploratory correlation — never earthquake prediction. | [`seismic-channel.md`](seismic-channel.md) |
| Muography | A multichannel muograph: feasibility simulation, tracks, open-sky and transmission maps, first-order opacity. | [`muography.md`](muography.md) |

They were milestones M5 and M6 of the roadmap of 2026-11-06. The data model of M1 (multichannel
events and sampled streams) already supports both, so starting either needs no rewrite.

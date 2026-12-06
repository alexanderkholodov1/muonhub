# Parallel project — Muography

> Status: **parked** (maintainer, 2026-12-05): a parallel project inside MuonHub, advanced later and
> only when the maintainer says so. Until then the work is perfecting what exists
> ([`../ROADMAP.md`](../ROADMAP.md)). Items: [`../BACKLOG.md`](../BACKLOG.md#m6--muography).
> Below: the plan as approved on 2026-11-06 for milestone M6, kept as the starting point. Its
> software-only fallback (simulated data recovered within a declared error) was approved that day.

## Plan of 2026-11-06

**Goal:** feasibility simulation (EcoMug, PUMAS) → the muograph identified from its output as a
multichannel device type → event building and tracks in the agent → open-sky angular rate maps
compared with an acceptance-folded flux model → transmission ratio maps with counting uncertainty
from both exposures and an exposure-time estimate → a first-order line-of-sight opacity; heavy
inversion stays in an offline service on free compute.

**Validation before the PR opens:** quantitative criteria (including the maximum acceptable error)
fixed by the feasibility study before acquisition; the open-sky counts tested against the
acceptance-folded prediction, and the transmission of an independently characterized target
measured to the declared precision. If the hardware is not ready, the milestone may close as a
clearly labelled software-only milestone (approved 2026-11-06): simulated open-sky and target data
whose planted values are recovered within the declared error, with the physical validation left
explicitly outstanding.

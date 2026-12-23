# 0114 — Muography checked against EcoMug and PUMAS

- **Status:** done
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); physicist reviewer
- **Depends on:** spec 0096 (B-MU-01, B-MU-06); ADR-005, ADR-006

## Context

The validation of spec 0096 is self-consistent: the simulator and the analysis share the flux model and
the range table, so it cannot see an error in either. Two published tools were written by others:

- **EcoMug 3.0** (Pagano et al., NIM A 1014 (2021) 165732): generates muons at the surface from its own
  parametrization of measured data. It checks the **flux**: spectrum and zenith dependence.
- **PUMAS 1.2.3** (Niess et al., Comput. Phys. Commun. 229 (2018) 54): transports muons through matter with
  random energy losses. It checks the **range table** and the assumption that every muon loses the mean
  energy (CSDA).

This is not a physical validation, which needs the real muograph, and it says nothing about the altitude
factor: EcoMug has no altitude, so the fluxes are compared at sea level.

## Licences

- EcoMug is GPL-3.0-or-later and header-only: a program that includes it is under the GPL. Neither EcoMug
  nor such a program is in this repository (MIT); only the numbers it printed are.
- PUMAS is LGPL-3.0-or-later and is linked as a library. Our driver (`tools/analysis/pumas_survival.c`) is
  ours; PUMAS and its material tables are fetched from their own repositories.

## Functional requirements

- **FR1 — Range:** the CSDA range of PUMAS in standard rock against `csdaRange`, between and on the rows of
  the table.
- **FR2 — Straggling:** the probability that a muon crosses X with random losses (scattering and decay off),
  folded with the flux model, against the flux above the CSDA threshold. The ratio is the error that the
  first-order opacity makes at that X.
- **FR3 — Flux:** the spectrum and the zenith dependence of EcoMug on a horizontal plane against the flux model
  at sea level, over the same bins; the rate above 1 GeV/c.
- **FR4 — What matters:** the transmission of a given opacity computed with each flux.
- **FR5 — Bounds first:** `packages/muography/validation/external/bounds.json` is committed alone before the
  first run. A bound that is not met stays in the report as not met; it is never widened.

## Data integrity (ADR-006)

No measured data. The tools' outputs are stored as printed, with version, commit, seed and settings.

## Acceptance criteria (verifiable)

- [x] CA1: the commit of the bounds precedes that of the outputs
- [x] CA2: `pnpm --filter @muonhub/muography validate` writes `external/REPORT.md` from the stored outputs
- [x] CA3: `docs/science/MUOGRAPHY.md` states the results and their limits
- [x] CA4: physicist review (2026-12-23: calculation confirmed; its five findings on the wording applied)

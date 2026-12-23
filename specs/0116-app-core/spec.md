# 0116 — What an interface computes, apart from how it looks

- **Status:** done
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent
- **Depends on:** spec 0088 (web app), spec 0113 (behaviour matrix); ADR-005

## Context

The maintainer will redesign the interface. Until now part of what the web computes and reads (statistics of
an hour, comparisons, files to download, who may do what) lived beside its screens, so replacing a screen
could change a number. His decision of 2026-12-23: move it out before the redesign.

## Functional requirements

- **FR1 — Package `@muonhub/app-core`** holds what an interface needs that is not drawing: computations for
  the screens, reading through `DataProviderV2`, files built for download, what a role may do, and the
  reading of what a person types.
- **FR2 — Boundary:** no React, no DOM, no environment variables, no texts for people. It compiles without
  the DOM types, so using one is a build error. A problem is returned as a code; the interface words it.
- **FR3 — One path per module** (`@muonhub/app-core/science/data`), with no common index: several modules
  have constants and types of the same name.
- **FR4 — Same behaviour:** code is moved, not rewritten. Its tests move with it.
- **FR5 — Stays in the web:** React hooks and their polling, saving a file or an image, the browser's serial
  port and storage, build and configuration variables, the drawing mathematics of the globe and the plates,
  and everything that uses the texts. Also a direct call of one function of a package with what the
  screen holds (`feasibilityFor`, `makeCard`, `applyRecipe`), the state of a form, and the few records that are only
  the fields of a form (a station, a device, an announcement), which the schemas of `@muonhub/shared` check.

## How to check a screen before replacing it

A search for exported functions is not enough: look inside the component for what computes a number, reads
several pages of data or builds a record to store. None of it belongs in a `.tsx`.

## Acceptance criteria

- [x] CA1: `packages/app-core` builds without the DOM types and passes the 80 % coverage gate.
- [x] CA2: the web's unit and browser suites pass without a change in what they expect.

# 0100 — External data and offline collection

- **Status:** in-progress (built; physicist review pending)
- **Release:** `v6.0.0` (branch `v6.0.0-alpha.0.4.3/toward-v6.0.0`)
- **Owner:** Agent (writes, implements); physicist, security and code reviewers before the PR
- **Depends on:** spec 0095 (comparison physics: alignment, correlation with n_eff, lagged
  correlation), ADR-005 (Firebase Spark: no Cloud Functions), ADR-009; ledger
  [`docs/product/plans/v6.0.0.md`](../../docs/product/plans/v6.0.0.md) B-M4-07, B-M4-08, B-M4-09

## Context

A muon rate means more beside the space weather of the same days: geomagnetic indices (Kp, Dst),
solar storms, and neutron monitors, whose Forbush decreases a muon detector also sees, smaller
(backlog B-M4-07; archived specs 0027–0030, 0081). MuonHub runs on the Firebase free tier, so there
is no server to fetch these sources: the browser fetches the ones whose servers allow it, and reads
the others from the file the person downloads from the source's own site, with the same parser.
CORS was checked on 2026-12-20: NOAA SWPC and NASA DONKI (`api.nasa.gov`) send
`Access-Control-Allow-Origin: *`; NMDB NEST, GFZ Kp and WDC Kyoto Dst do not.

It is not: a store of external data in MuonHub's database, a forecast, or a claim of causation.

## Functional requirements

- **FR1 — Source catalogue.** Each source has a name, homepage, download page, whether a browser
  may fetch it, cadence, and the provider's own citation, shown wherever its data is shown.
- **FR2 — Parsers.** NOAA SWPC planetary K index JSON; GFZ Kp JSON; NASA DONKI geomagnetic storms
  (`GST`); NMDB NEST ASCII (one series per station); WDC Kyoto monthly Dst table (values may touch,
  as in `-33-131`; 9999 is missing). Input is checked against the shape the source publishes and
  refused otherwise (`unexpected-shape`), never coerced; missing values are counted and left out;
  text input is limited to 5 MB.
- **FR3 — Browser fetch.** SWPC Kp (last 7 days) and DONKI storms of a range (public `DEMO_KEY`),
  size-limited, through the same parsers.
- **FR4 — Forbush-decrease detector.** Deterministic: rolling 24 h median baseline (needs half the
  window), a crossing at ≥ 3 % below it (1 % for the charged-particle rate), the minimum within 72 h, depth,
  half recovery; the search resumes after the half recovery. It finds dips; calling one a Forbush
  decrease also needs the storm context, which the page shows beside it.
- **FR5 — Web `/app/external`.** A stream of the user's and a UTC range; the external series as
  % from its median (neutron monitors) or in its own units (Kp, Dst); storms and detected decreases
  as vertical lines; Pearson r on the source's cadence with n_eff (Bretherton et al. 1999), the
  p-value only when n_eff allows it, and the strongest lag within ±8 intervals with a warning that
  the best of many lags looks stronger than it is; the citations of the sources used. The page says
  that the muon rate is not pressure-corrected and that a correlation is exploratory.
- **FR6 — Open data references (B-M4-08).** `docs/science/OPEN-DATA.md`: what each project publishes,
  its access, terms, the citation it asks for, browser access, and which suit a high-cutoff station.
- **FR7 — Offline collection (B-M4-09).** Time quality: a clock disciplined by a GPS/PPS reference
  is labelled `gps`; an unsynchronized clock on a station that declares an RTC (`clock.rtc`) is
  labelled `rtc`, with no offset claimed; otherwise `ntp` or `none` as before. Sealed bundles:
  `muonhub-agent bundle export <folder>` writes the pending upload items, sessions and clock log
  with `SHA256SUMS`; `bundle import <folder>` checks the sums and the file set, refuses items of a
  stream other than the importing agent's (the uploader sends every item to its own stream), and
  enqueues them; already-queued items and write-once minutes make re-imports harmless.

## Acceptance criteria

- [x] CA1: `@muonhub/external-data` tests on answers recorded from the real services (2026-12-20):
      each parser; refusals of wrong shapes; missing values; fetch errors (HTTP, non-JSON, size).
- [x] CA2: the detector finds the May 2024 decrease in the recorded NMDB data: Oulu crossing
      2024-05-10 21 UT, depth 10.4 %; Mexico 22 UT, 7.5 % (smaller at higher cutoff rigidity);
      deterministic on synthetic dips; nothing below the threshold.
- [x] CA3: web tests: each source's file recognised (saved HTML pages included); a stream that
      follows Oulu correlates with r > 0.99 and, being slow, gets no p-value; a refused fetch is
      explained.
- [x] CA4: agent tests: export, sealed sums, clock log; import once, re-import adds nothing;
      another stream's bundle refused; altered, missing or extra files refused; GPS/PPS → `gps`,
      declared RTC → `rtc` without an offset.
- [x] CA6: FR6 written from the projects' own pages (2026-12-19), every fact linked.
- [ ] CA5: physicist review of FR4 and FR5 wording.

## Amendment (2026-12-22, independent physics review)

- **FR4:** a decrease needs at least 3 points and 3 hours below the threshold, and 3 σ.
- **FR5:** no p-value under 10 effective pairs. A station of the network that stopped sending does not
  spoil the file; the fixed columns of the Kyoto files are read by position.

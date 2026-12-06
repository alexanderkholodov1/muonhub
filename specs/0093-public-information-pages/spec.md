# 0093 — Public information pages: science, about, join, data

- **Status:** in-progress (written and built 2026-12-06; the maintainer reviews it on localhost with
  the pages, step 5 of [`v6.0.0-beta.1`](../../docs/product/plans/v6.0.0-beta.1.md))
- **Release:** `v6.0.0-beta.1`
- **Depends on:** spec 0088 (foundation, i18n, design tokens), spec 0092 (landing, header, footer);
  [`PUBLIC-SITE-PLAN.md`](../../docs/product/PUBLIC-SITE-PLAN.md) §4–§7;
  [`THEORETICAL-FOUNDATION.md`](../../docs/science/THEORETICAL-FOUNDATION.md) §0–§10, §13

## Context

The public site has the landing (`/`) and the network (`/network`). The public site plan also names
Science, About, Join and Data. They are static text: no data is read, no account is needed. Live
(`/live`), Documentation, Privacy and Terms, and Contact stay out of this release (Live waits for
the agent at the laboratory; Contact waits for an address from the maintainer).

## Functional requirements

- **FR1 — Science (`/science`):** cosmic rays and air showers; the muon and time dilation; what the
  detector measures (charged particles, MIP-type events; never "a muon" per event); the pulse-size
  spectrum and its ceiling; why one minute is not enough (Poisson, √N, hours); the corrections that
  come before calling a change a cosmic signal (dead time, pressure with a local coefficient,
  temperature); coincidence, when "muon" is the right word; Ecuador's cutoff rigidity; space weather
  and Forbush decreases; references. Every number from THEORETICAL-FOUNDATION; the physicist
  reviewer checks the wording in both languages.
- **FR2 — About (`/about`):** what MuonHub is; who is behind it, as far as known (created by
  Alexander Kholodov; first detector at LEOPARD Lab, USFQ; MuNRa firmware from CosmicWatch v3X; MIT
  code on GitHub); the history from MuNRa 1.0 to MuonHub 6; that this is a beta whose live data
  still comes, read-only, from v5. Contact: the maintainer's Google account (his decision, 2026-12-06),
  also in the footer of every public page.
- **FR3 — Join (`/join`):** the steps to add a station as they exist today: account, station (exact
  location private, public precision chosen by the owner), device (CosmicWatch v2, v3X, MuNRa),
  stream, the agent on Linux (Ubuntu x64, link to its guide), sharing; what comes later (other
  detectors). Links to `/signup` and `/network`.
- **FR4 — Data (`/data`):** licences (public data CC BY 4.0, code MIT); private data stays private;
  what a minute record holds; how to cite, with the build version; downloads not available yet,
  said plainly.
- **FR5 — Navigation:** the header links Science and Join; the footer links every public page.

## Non-functional requirements

- Static export, no new dependency, no Firebase read; text only from the message catalogues
  (English and Spanish).
- Same design language as the landing and the network page: a night hero, then paper sections;
  body text ≥ 16 px; one `h1` per page.
- WCAG 2.2 AA (axe) in both themes and viewports.

## Acceptance criteria (verifiable)

- [x] CA1: `/science`, `/about`, `/join`, `/data` build in the static export and render their `h1`.
- [x] CA2: axe finds no violation on the four pages in both themes and both viewports (end-to-end).
- [x] CA3: the header reaches Science and Join, and the footer every public page (end-to-end).
- [x] CA4: the physicist reviewer finds no incorrect scientific claim in either language (2026-12-06:
  no veto; ten corrections — overclaims about relativity, direction, the galactic origin and the size
  of real changes, the β range, the 2 MeV condition, events instead of particles, two references —
  all applied in both languages).
- [ ] CA5: the maintainer reviews the pages on localhost at 1366 and 390 px.

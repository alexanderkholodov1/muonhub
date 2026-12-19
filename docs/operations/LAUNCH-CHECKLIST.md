# Launch checklist — `v6.0.0` (backlog B-M7-06)

> Every line is checked before the maintainer is asked for the pull request to `main`. The pull request
> runs every check (CASPIAN `system/versioning.md`); he never sees one fail.

## His decisions
- [ ] The decisions of `docs/product/plans/v6.0.0.md` (D1–D11) answered and applied.
- [ ] He approved the functionality on localhost or the beta link; then the polish was done.

## Polish (after his approval, never skipped before the release)
- [ ] Every page on small phone, phone sideways, tablet both ways, low laptop, Full HD, 2560 × 1440,
      ultrawide, 4K; Chrome, Firefox and Safari engines; dark and light themes.
- [ ] Translations: English, Spanish, Brazilian Portuguese; locale-aware units.
- [ ] Accessibility (axe clean in both themes; keyboard; reduced motion; larger text).
- [ ] User manual and FAQ complete (`docs/user-manual/`), linked from `/docs`.

## Correctness
- [ ] Full CI locally and on GitHub: typecheck, lint, format, build, unit, emulator (data-provider, agent),
      end-to-end, gitleaks.
- [ ] Independent reviews applied: code, security (rules, admin, ops), silent failures, documentation, physicist
      (science, seismic, muography).
- [ ] Known-answer validations green: science (planted coincidences and dips), muography (declared error
      bounds), seismic (feature recomputation, null false-positive rate).

## Data and operations
- [ ] Migration dry run reconciled against the `munra-1` cold dump; quarantine report read by him.
- [ ] Backup and a real restore drill to the private vault (with his yes to create it).
- [ ] Quota monitor showing the runway at the expected load; App Check in monitor mode, then enforced.
- [ ] `muonhub` rules and indexes deployed by him or with his yes; Authentication providers enabled.

## Release
- [ ] `changes/*.md` compiled into `CHANGELOG.md` under the number he chose.
- [ ] `CITATION.cff` with the release; Zenodo DOI and the dataset published with his yes.
- [ ] Cutover done with him (`docs/operations/CUTOVER.md`); v5 stays online read-only.
- [ ] Smoke test of `muonhub.web.app` after his merge: home, live page, sign-in, a stream, an export.

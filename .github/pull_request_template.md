<!-- MuonHub — release pull request (title: `vX.Y.Z-beta.N: <what it delivers>`). It opens with the
     maintainer's yes, when CI is green, the work is independently reviewed, and he has reviewed it on
     localhost or the beta link (ADR-010). Fill every section. -->

## Release
- **Release:** `v?.?.?-beta.?` (the merge makes this tag)
- **Approved step plan:** `docs/product/plans/<release>.md`
- **Specs delivered:** `specs/NNNN-…`

## What this release delivers
<!-- What the project gains, in product/engineering terms (CONTRIBUTING.md). -->

## Review and validation
- [ ] Every CI step green locally and on GitHub (typecheck · lint · format · build · test, emulator
      tests, web end-to-end, gitleaks)
- [ ] Reviewer subagents run (author ≠ reviewer): code-reviewer · security-reviewer (rules/auth) ·
      silent-failure-hunter · docs-auditor · physicist (science) — findings resolved or recorded
- [ ] The maintainer reviewed it on localhost or the beta link (`muonhub-dev`)
- [ ] Real-hardware runs since the last release, if any (describe; they do not gate the merge)
<!-- Paste evidence: outputs, measurements, screenshots. -->

## Guardrails (AGENTS.md)
- [ ] Data integrity: raw data never overwritten; derived data labelled with provenance (ADR-006)
- [ ] Scientific honesty: single-SiPM = charged-particle / MIP-type rate, never "muons"
- [ ] Free tier only; quota impact assessed (ADR-005)
- [ ] Backend SDKs only inside `packages/data-provider`
- [ ] Security baseline respected; no secrets in code or logs (ADR-009)
- [ ] English everywhere; terminology per ADR-004
- [ ] Docs updated per the AGENTS.md matrix; `docs/STATUS.md` updated; change notes compiled into
      `CHANGELOG.md`

## Known limitations and follow-ups
<!-- Deferred work, open questions, anything reviewers should scrutinize. -->

---
> Only the maintainer merges to `main`. No tool-attribution lines in this description.

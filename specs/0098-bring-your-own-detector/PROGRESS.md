# Spec 0098 — progress

| Part | State |
| --- | --- |
| `@muonhub/byod`: parser (moved from the agent), detection, proposals, draft and sample check, lifecycle | built, 21 tests |
| Contracts: `labels`, `forkedFrom`, `DeviceTypeFeedbackSchema` | built |
| Data layer: status moves with audit entry, labels, feedback (memory and Firebase) | built, 5 tests |
| Firestore rules: readers by status, author moves, admin labels, feedback threads | built, 12 emulator tests |
| Web: catalogue, a type's page, configuration terminal | built, 4 tests; waiting for the maintainer to see it |

Known limits:
- The type's page lets the author publish a draft to the community without re-running the sample
  check (the check needs the sample, which is not stored). The terminal blocks it; the page does not.
- Spanish strings and the polish pass (devices, themes, accessibility) wait for the maintainer's
  approval of the screens.

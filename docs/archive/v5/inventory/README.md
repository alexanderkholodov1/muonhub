# What v5 does — the inventory v6 is checked against

**The maintainer's rule (2026-12-06): v6 is based on v5.** v6 has everything v5 has, plus the new;
any difference from v5 is written, justified and decided by him. v5 runs in production and settled
many questions over time; v6 must not re-discover them.

These three files describe v5 as it is on `origin/v5-production` (about 10 800 lines), every
behaviour with `file:line`. They were written on 2026-12-06 by reading agents from the code alone;
they are descriptions, not yet checked line by line against v6.

| File | Covers |
|---|---|
| [`acquisition.md`](acquisition.md) | serial reading (Web Serial, Python bridge), line formats, minute aggregation, file import, writes |
| [`data-and-accounts.md`](data-and-accounts.md) | Realtime Database tree and units, rules, profiles, sessions, sharing, authentication, admin, exports |
| [`user-interface.md`](user-interface.md) | every screen, chart, control, setting and text; README and CLAUDE.md of v5 against its code |

They also list v5's own defects (for example private profiles readable by anyone, a user able to
make themselves admin, dead time shown as "%" without being a percentage). Those are rows v6 must
**not** copy; each still needs his decision when v6 behaves differently.

## Next step (not done)

A **parity matrix**: one row per v5 behaviour, with v6's status (same / missing / planned /
different / v6-only), the v6 `file:line`, and for each difference whether it is intended and
documented. Work from these files plus the v6 code; check the important rows by reading both codes.

## Real detector captures

The production detector (MuNRa firmware, display-case machine) can be read without interrupting v5
with Linux usbmon. Captures and the two scripts used (`usbmon_lines.py`, `analyze_capture.py`) are in
the git-ignored `private/captures/` of the main checkout. First result (2026-12-06, 302 events,
119 s): the 8th column is the **per-event** dead time in µs (≈ 6 ms, ≈ 44 ms when the pressure and
temperature sensor is read; ≈ 9 % of the time in total), as v5 reads it; v6's MuNRa device type
still says "cumulative, unverified" and v6's aggregator does not handle per-event dead time yet.

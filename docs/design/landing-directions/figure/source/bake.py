"""Writes ../data/: the recorded data the page shows, from an export of the public v5 profiles.

Run: python bake.py <export.json>
Reads only recordings marked public: times, counts, pulse sizes, pressure, temperature and dead time. Nothing is
corrected, smoothed or filled in: a minute that was not recorded stays absent (0 in minutes.bin).
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "data"
QUITO = timezone(timedelta(hours=-5))
LIVE = "hs_500a_2"
profiles = json.loads(Path(sys.argv[1]).read_text(encoding="utf8"))["profiles"]


def minutes(profile: dict) -> dict[int, dict]:
    out = {}
    for key, s in profile.get("sessions", {}).items():
        m = {int(k): v for k, v in (s.get("minutes") or {}).items()}
        if m and not key.startswith("session_"):  # an uploaded file: its first and last minutes are incomplete
            del m[min(m)], m[max(m)]
        out |= m
    return out


# Every public recording: how much of each day of 2026 it covers.
jan1 = int(datetime(2026, 1, 1, tzinfo=QUITO).timestamp())
recordings = []
for key, profile in profiles.items():
    m = minutes(profile)
    if profile.get("visibility") != "public" or not m:
        continue
    cover = [0] * 365
    for t in m:
        cover[(t - jan1) // 86400] += 1
    recordings.append({"key": key, "name": profile["name"], "minutes": len(m), "counts": sum(v["ec"] for v in m.values()), "first": min(m), "last": max(m), "days": [round(c / 14.4) for c in cover]})
recordings.sort(key=lambda r: -r["last"])

live = minutes(profiles[LIVE])
times = sorted(live)
first, last = times[0], times[-1]
raw = np.zeros((last - first) // 60 + 1, dtype=np.uint8)
for t in times:
    raw[(t - first) // 60] = live[t]["ec"]
(OUT / "minutes.bin").write_bytes(raw.tobytes())

# The same record by the hour, to download.
rows = ["hour_start_utc,minutes_recorded,counts,counts_per_minute,uncertainty_sqrt_n,pressure_hpa,temperature_c,dead_time_fraction"]
hours: dict[int, list[int]] = {}
for t in times:
    hours.setdefault(t // 3600, []).append(t)
for h, ts in sorted(hours.items()):
    n, c = len(ts), sum(live[t]["ec"] for t in ts)
    p, k = np.mean([live[t]["pr"] for t in ts]) / 100, np.mean([live[t]["tp"] for t in ts])
    dead = sum(live[t]["ec"] * live[t]["dt"] for t in ts) / (60 * n)
    rows.append(f"{datetime.fromtimestamp(h * 3600, timezone.utc):%Y-%m-%dT%H:%MZ},{n},{c},{c / n:.3f},{math.sqrt(c) / n:.3f},{p:.2f},{k:.2f},{dead:.4f}")
(OUT / "usfq-hourly.csv").write_text("\n".join(rows) + "\n", newline="\n")

# The mean day: pressure and counts by the hour of Quito.
fold = []
for h in range(24):
    ts = [t for t in times if (t - 5 * 3600) % 86400 // 3600 == h]
    c = sum(live[t]["ec"] for t in ts)
    fold.append({"n": len(ts), "rate": round(c / len(ts), 3), "sigma": round(math.sqrt(c) / len(ts), 3), "hpa": round(float(np.mean([live[t]["pr"] for t in ts])) / 100, 3)})

# Its slope: counts against pressure, hour by hour (complete hours only).
full = [ts for ts in hours.values() if len(ts) == 60]
y = np.log([np.mean([live[t]["ec"] for t in ts]) for ts in full])
x = np.array([np.mean([live[t]["pr"] for t in ts]) / 100 for ts in full])
x -= x.mean()
beta = float((x @ y) / (x @ x))
error = float((y - y.mean() - beta * x).std() / math.sqrt(x @ x))

# Every public recording by the hour, in one file. The medians keep a single wrong reading out of the hour's pressure. Dead
# time is left out: the uploaded files (PLANE, COSMIC-3) hold it in another unit.
rows = ["recording,hour_start_utc,minutes_recorded,counts,counts_per_minute,uncertainty_sqrt_n,pressure_hpa_median,temperature_c_median"]
for r in recordings:
    m, by_hour = minutes(profiles[r["key"]]), {}
    for t in sorted(m):
        by_hour.setdefault(t // 3600, []).append(m[t])
    for h, vs in sorted(by_hour.items()):
        n, c = len(vs), sum(v["ec"] for v in vs)
        rows.append(f"{r['name']},{datetime.fromtimestamp(h * 3600, timezone.utc):%Y-%m-%dT%H:%MZ},{n},{c},{c / n:.3f},{math.sqrt(c) / n:.3f},{np.median([v['pr'] for v in vs]) / 100:.2f},{np.median([v['tp'] for v in vs]):.2f}")
(OUT / "all-hourly.csv").write_text("\n".join(rows) + "\n", newline="\n")

recent = times[-60:]
events = sorted((v["ts"], v["sipm"]) for v in profiles[LIVE]["realtime"].values())[-600:]
page = {
    "recordings": recordings,
    "first": first,
    "fold": fold,
    "beta": [round(beta * 100, 3), round(error * 100, 3)],
    "hour": [{"t": t, "c": live[t]["ec"], "hpa": live[t]["pr"] / 100, "temp": live[t]["tp"], "dead": live[t]["dt"], "mv": live[t]["sm"]} for t in recent],
    "events": {"start": events[0][0], "at": [e[0] - events[0][0] for e in events], "mv": [e[1] for e in events]},
}
(OUT / "record.json").write_text(json.dumps(page, separators=(",", ":")), newline="\n")
print(sum(r["counts"] for r in recordings), sum(r["minutes"] for r in recordings), len(times), len(raw), page["beta"])
for r in recordings:
    print(r["name"], r["minutes"], r["counts"])

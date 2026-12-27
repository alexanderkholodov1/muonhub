"""Writes ../cutoff.js: vertical cutoff rigidity every ten degrees, for 2026, in the IGRF-14 internal field.

Run: python cutoff_grid.py
The field, the start of each path and the rules are those of tools/analysis/cutoff.py; here all the
places of a latitude are traced together, which is what makes a whole map affordable. It checks itself
first against that tool's value for Quito (12.44 GV). Rows go from 80 S to 80 N, each from 180 W
eastwards. From 70 degrees poleward it is written as 0: under the smallest rigidity traced here.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[4] / "tools/analysis"))
from cutoff import ATMOSPHERE, C_KM, FAR, RE, coefficients, field, start  # noqa: E402

YEAR, STEP, LOWEST, STEPS = 2026.0, 0.1, 0.2, 6000


def cutoffs(places: list[tuple[float, float]]) -> list[float]:
    g, h = coefficients(YEAR)
    dipole = np.array([g[1, 1], h[1, 1], g[1, 0]])
    b0 = np.linalg.norm(dipole)
    scans, p, v = [], [], []
    for lat, lon in places:
        p0, up = start(lat, lon, ATMOSPHERE)
        guess = 14.9 * (b0 / 31100) * (1 - (up @ dipole / b0) ** 2) ** 2
        scan = np.arange(max(LOWEST, 0.25 * guess - 0.5), guess + 9, STEP)
        scans.append(scan)
        p.append(np.repeat(p0[:, None], len(scan), 1))
        v.append(np.repeat(up[:, None], len(scan), 1))
    k, p, v = C_KM / np.concatenate(scans), np.hstack(p), np.hstack(v)
    floor = np.linalg.norm(p, axis=0) - 1
    ok, live = np.zeros(len(k), dtype=bool), np.arange(len(k))

    def bend(q, u, k):
        b = field(q, g, h)
        return -k * np.array([u[1] * b[2] - u[2] * b[1], u[2] * b[0] - u[0] * b[2], u[0] * b[1] - u[1] * b[0]])

    for _ in range(STEPS):
        r = np.linalg.norm(p, axis=0)
        ds = np.minimum(0.06 / (k * 6.5e-5 * (RE / r) ** 3), 0.03 * r)
        k1 = bend(p, v, k)
        k2 = bend(p + ds / 2 * v, v + ds / 2 * k1, k)
        k3 = bend(p + ds / 2 * (v + ds / 2 * k1), v + ds / 2 * k2, k)
        k4 = bend(p + ds * (v + ds / 2 * k2), v + ds * k3, k)
        p = p + ds * v + ds**2 / 6 * (k1 + k2 + k3)
        v = v + ds / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
        v /= np.linalg.norm(v, axis=0)
        r = np.linalg.norm(p, axis=0)
        gone = r > FAR
        ok[live[gone]] = True
        stay = ~gone & (r > floor)
        live, p, v, k, floor = live[stay], p[:, stay], v[:, stay], k[stay], floor[stay]
        if len(live) == 0:
            break

    out, at = [], 0
    for scan in scans:
        o, at = ok[at : at + len(scan)], at + len(scan)
        if not o[-1] or (o[0] and scan[0] > LOWEST):
            raise ValueError(f"the cutoff is outside the rigidities scanned: {places[len(out)]}")
        if o.all():
            out.append(LOWEST)
            continue
        last = np.flatnonzero(~o)[-1]
        out.append(round(float(scan[last] + STEP - STEP * np.count_nonzero(o[:last])), 2))
    return out


def row(lat: int) -> list[float]:
    if abs(lat) >= 70:
        return [0.0] * 36
    values = cutoffs([(lat, lon) for lon in range(-180, 180, 10)])
    print(lat, min(values), max(values), flush=True)
    return values


if __name__ == "__main__":
    quito, mexico = cutoffs([(-0.2, -78.45), (20, -100)])
    print("Quito", quito, "20 N 100 W", mexico, flush=True)
    assert abs(quito - 12.44) < 0.15
    with ProcessPoolExecutor(6) as pool:
        values = [v for r in pool.map(row, range(-80, 81, 10)) for v in r]
    text = "// Vertical cutoff rigidity (GV), 2026, IGRF-14 internal field. Made by source/cutoff_grid.py.\n"
    (HERE.parent / "cutoff.js").write_text(text + "export const CUTOFF = " + json.dumps(values) + ";\n", newline="\n")
    print("written")

"""Vertical geomagnetic cutoff rigidity of a place, by tracing trajectories in the IGRF field.

A particle that arrives vertically with rigidity R followed the path that one of opposite charge would
take leaving vertically. If that path escapes, R is allowed; if it returns to the atmosphere (or never
leaves), it is forbidden. Between the highest forbidden and the lowest allowed rigidity lies the
penumbra; the effective cutoff is the highest forbidden rigidity minus the allowed widths under it
(Cooke et al., Ann. Geophys. 9 (1991) 387).

Only the internal field (IGRF-14, https://doi.org/10.25921/xhr3-0t19), so a quiet day is assumed.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np

RE = 6371.2  # km, IGRF reference radius
ATMOSPHERE = 20.0  # km, usual top for cutoffs
FAR = 25 * RE
C_KM = 299.792458  # GV per (T km): 1/gyroradius[km] = C_KM * B[T] / R[GV]
DEGREE = 10


def coefficients(year: float) -> tuple[np.ndarray, np.ndarray]:
    rows = [
        line.split()
        for line in (Path(__file__).parent / "data/igrf14coeffs.txt").read_text().splitlines()
        if line[:2] in ("g ", "h ")
    ]
    epochs = np.arange(1900.0, 2025.1, 5.0)
    g, h = np.zeros((DEGREE + 1, DEGREE + 1)), np.zeros((DEGREE + 1, DEGREE + 1))
    for kind, n, m, *values in rows:
        n, m = int(n), int(m)
        if n > DEGREE:
            continue
        v = np.array(values, dtype=float)
        # The last column is the change per year after 2025.
        value = v[-2] + v[-1] * (year - 2025) if year > 2025 else np.interp(year, epochs, v[:-1])
        (g if kind == "g" else h)[n, m] = value
    return g, h


def field(p: np.ndarray, g: np.ndarray, h: np.ndarray) -> np.ndarray:
    """B (T) at points p (3 x N, km, Earth-fixed Cartesian)."""
    x, y, z = p
    r = np.sqrt(x * x + y * y + z * z)
    ct = z / r
    st = np.maximum(np.sqrt(np.maximum(1 - ct * ct, 0)), 1e-9)
    phi = np.arctan2(y, x)
    br, bt, bp = np.zeros_like(r), np.zeros_like(r), np.zeros_like(r)
    cos = [np.cos(m * phi) for m in range(DEGREE + 1)]
    sin = [np.sin(m * phi) for m in range(DEGREE + 1)]
    # Schmidt semi-normalised Legendre functions and their derivatives, column by column in m.
    pmm, dmm = np.ones_like(r), np.zeros_like(r)
    for m in range(DEGREE + 1):
        if m == 1:
            pmm, dmm = st, ct
        elif m > 1:
            k = np.sqrt(1 - 1 / (2 * m))
            pmm, dmm = k * st * pmm, k * (st * dmm + ct * pmm)
        p1, d1, p2, d2 = pmm, dmm, np.zeros_like(r), np.zeros_like(r)
        for n in range(max(m, 1), DEGREE + 1):
            if n > m:
                a = (2 * n - 1) / np.sqrt(n * n - m * m)
                b = np.sqrt((n - 1) ** 2 - m * m) / np.sqrt(n * n - m * m)
                p1, p2, d1, d2 = a * ct * p1 - b * p2, p1, a * (ct * d1 - st * p1) - b * d2, d1
            s = (RE / r) ** (n + 2)
            gc = g[n, m] * cos[m] + h[n, m] * sin[m]
            br += (n + 1) * s * gc * p1
            bt -= s * gc * d1
            bp += s * m * (g[n, m] * sin[m] - h[n, m] * cos[m]) * p1 / st
    cp, sp = np.cos(phi), np.sin(phi)
    return 1e-9 * np.array(
        [
            (br * st + bt * ct) * cp - bp * sp,
            (br * st + bt * ct) * sp + bp * cp,
            br * ct - bt * st,
        ]
    )


def start(lat: float, lon: float, height: float) -> tuple[np.ndarray, np.ndarray]:
    """Position (km) and vertical direction of a geodetic (WGS-84) place."""
    f, a = 1 / 298.257223563, 6378.137
    e2 = f * (2 - f)
    la, lo = np.radians([lat, lon])
    n = a / np.sqrt(1 - e2 * np.sin(la) ** 2)
    up = np.array([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)])
    return (
        np.array([(n + height) * up[0], (n + height) * up[1], (n * (1 - e2) + height) * up[2]]),
        up,
    )


def allowed(rigidity: np.ndarray, lat: float, lon: float, year: float, steps: int = 6000) -> np.ndarray:
    """A path still going after `steps` is nearly trapped and counts as forbidden (usual rule)."""
    g, h = coefficients(year)
    p0, v0 = start(lat, lon, ATMOSPHERE)
    n = len(rigidity)
    p, v = np.repeat(p0[:, None], n, 1), np.repeat(v0[:, None], n, 1)
    out = np.zeros(n, dtype=bool)
    live = np.arange(n)

    def bend(q: np.ndarray, u: np.ndarray, k: np.ndarray) -> np.ndarray:
        return -k * np.cross(u, field(q, g, h), axis=0)

    for _ in range(steps):
        k = C_KM / rigidity[live]
        r = np.linalg.norm(p, axis=0)
        # A fraction of the smallest gyroradius here (a dipole's strongest field at r).
        ds = np.minimum(0.06 / (k * 6.5e-5 * (RE / r) ** 3), 0.03 * r)
        k1 = bend(p, v, k)
        k2 = bend(p + ds / 2 * v, v + ds / 2 * k1, k)
        k3 = bend(p + ds / 2 * (v + ds / 2 * k1), v + ds / 2 * k2, k)
        v3 = v + ds * k3
        k4 = bend(p + ds * (v + ds / 2 * k2), v3, k)
        p = p + ds * v + ds**2 / 6 * (k1 + k2 + k3)
        v = v + ds / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
        v /= np.linalg.norm(v, axis=0)
        r = np.linalg.norm(p, axis=0)
        gone = r > FAR
        out[live[gone]] = True
        # Slightly under the start, so the first step is never taken for a return.
        stay = ~gone & (r > np.linalg.norm(p0) - 1)
        live, p, v = live[stay], p[:, stay], v[:, stay]
        if len(live) == 0:
            break
    return out


def cutoff(lat: float, lon: float, year: float, step: float = 0.02) -> dict[str, float]:
    # Störmer's formula for the dipole part puts the cutoff within a few GV; the scan goes from there.
    g, h = coefficients(year)
    dipole = np.array([g[1, 1], h[1, 1], g[1, 0]])
    p0, up = start(lat, lon, ATMOSPHERE)
    b0 = np.linalg.norm(dipole)
    guess = 14.9 * (b0 / 31100) * (1 - (up @ dipole / b0) ** 2) ** 2
    rigidity = np.arange(max(0.5, 0.6 * guess), guess + 4.0, step)
    ok = allowed(rigidity, lat, lon, year)
    if ok[0] or not ok[-1]:
        raise ValueError("the cutoff is outside the rigidities scanned")
    last = np.flatnonzero(~ok)[-1]
    lower, upper = rigidity[np.argmax(ok)], rigidity[last] + step
    effective = upper - step * np.count_nonzero(ok[:last])
    return {"lower": float(lower), "effective": float(effective), "upper": float(upper)}


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    a.add_argument("lat", type=float)
    a.add_argument("lon", type=float)
    a.add_argument("--year", type=float, default=2026.0)
    a.add_argument("--step", type=float, default=0.02, help="GV")
    o = a.parse_args()
    r = cutoff(o.lat, o.lon, o.year, o.step)
    print(f"effective {r['effective']:.2f} GV (penumbra {r['lower']:.2f} to {r['upper']:.2f} GV)")

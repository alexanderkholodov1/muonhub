"""Density of a target from muon opacities measured along many lines (backlog B-MU-06).

Each line gives an opacity X (g/cm2) with its uncertainty: X = sum over voxels of length x density. With
few directions this has no unique answer, so a prior is stated: a mean density, how much it may vary,
and over what distance neighbouring voxels resemble each other. The answer is the Gaussian posterior
(Tarantola, Inverse Problem Theory, 2005, sec. 3.2): a density and an uncertainty for every voxel, and
how much of it comes from the data and not from the prior (`resolution`, 0 to 1). A voxel with a low
resolution shows the prior, not a measurement.

Input, CSV with header: x,y,z (m, the detector), azimuth,zenith (deg, azimuth from +y to +x),
opacity,sigma (g/cm2). Heavy cases run on the maintainer's machines, never on paid ones.
"""

from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass(frozen=True)
class Grid:
    """A box of nx x ny x nz voxels from `origin`, `size` metres each."""

    origin: tuple[float, float, float]
    size: tuple[float, float, float]
    shape: tuple[int, int, int]

    def centres(self) -> np.ndarray:
        axes = [o + s * (np.arange(n) + 0.5) for o, s, n in zip(self.origin, self.size, self.shape)]
        return np.stack(np.meshgrid(*axes, indexing="ij"), axis=-1).reshape(-1, 3)


def directions(azimuth: np.ndarray, zenith: np.ndarray) -> np.ndarray:
    a, z = np.radians(azimuth), np.radians(zenith)
    return np.stack([np.sin(z) * np.sin(a), np.sin(z) * np.cos(a), np.cos(z)], axis=-1)


def lengths(grid: Grid, points: np.ndarray, direction: np.ndarray) -> np.ndarray:
    """Metres of each line (rows) inside each voxel (columns), exactly (slab method)."""
    low = grid.centres() - np.array(grid.size) / 2
    out = np.empty((len(points), len(low)))
    for i, (p, d) in enumerate(zip(points, direction)):
        d = np.where(np.abs(d) < 1e-12, 1e-12, d)
        a, b = (low - p) / d, (low + np.array(grid.size) - p) / d
        enter, leave = np.minimum(a, b).max(axis=1), np.maximum(a, b).min(axis=1)
        out[i] = np.maximum(0, leave - np.maximum(enter, 0))
    return out


@dataclass(frozen=True)
class Density:
    mean: np.ndarray
    sigma: np.ndarray
    resolution: np.ndarray
    chi2_per_line: float


def invert(
    grid: Grid,
    points: np.ndarray,
    direction: np.ndarray,
    opacity: np.ndarray,
    sigma: np.ndarray,
    prior_mean: float,
    prior_sigma: float,
    correlation_m: float,
) -> Density:
    """Densities in g/cm3."""
    if len(opacity) == 0:
        raise ValueError("no lines to invert")
    if not all(np.all(np.isfinite(v)) for v in (points, direction, opacity, sigma)):
        raise ValueError("every value of every line must be a finite number")
    if np.any(sigma <= 0):
        raise ValueError("every opacity needs a positive uncertainty")
    if not (prior_sigma > 0 and correlation_m > 0 and np.isfinite(prior_mean)):
        raise ValueError("the prior needs a density, a positive spread and a positive correlation")
    a = 100 * lengths(grid, points, direction)  # cm, so that opacity is g/cm2
    c = grid.centres()
    distance = np.sqrt(((c[:, None] - c[None]) ** 2).sum(-1))
    prior = prior_sigma**2 * np.exp(-distance / correlation_m)
    at = a @ prior
    s = at @ a.T + np.diag(sigma**2)
    gain = np.linalg.solve(s, at).T
    misfit = opacity - a @ np.full(len(c), prior_mean)
    mean = prior_mean + gain @ misfit
    cov = np.maximum(np.diag(prior) - np.einsum("ij,ji->i", gain, at), 0)
    left = opacity - a @ mean
    return Density(
        mean, np.sqrt(cov), 1 - cov / prior_sigma**2, float(np.mean((left / sigma) ** 2))
    )


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("lines", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--origin", type=float, nargs=3, required=True, help="m")
    p.add_argument("--size", type=float, nargs=3, required=True, help="m, one voxel")
    p.add_argument("--shape", type=int, nargs=3, required=True)
    p.add_argument("--density", type=float, required=True, help="prior mean, g/cm3")
    p.add_argument("--spread", type=float, required=True, help="prior 1 sigma, g/cm3")
    p.add_argument("--correlation", type=float, required=True, help="m")
    o = p.parse_args()
    with o.lines.open(newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        p.error(f"{o.lines} has no lines")
    col = {k: np.array([float(r[k]) for r in rows]) for k in rows[0]}
    grid = Grid(tuple(o.origin), tuple(o.size), tuple(o.shape))
    r = invert(
        grid,
        np.stack([col["x"], col["y"], col["z"]], axis=-1),
        directions(col["azimuth"], col["zenith"]),
        col["opacity"],
        col["sigma"],
        o.density,
        o.spread,
        o.correlation,
    )
    with o.out.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["x", "y", "z", "density", "sigma", "resolution"])
        for c, *v in zip(grid.centres(), r.mean, r.sigma, r.resolution):
            w.writerow([*np.round(c, 3), *np.round(v, 4)])
    print(f"{len(rows)} lines, {len(r.mean)} voxels, chi2 per line {r.chi2_per_line:.2f}")


if __name__ == "__main__":
    main()

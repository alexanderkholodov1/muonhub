"""Writes ../cutoff.js: vertical cutoff rigidity every ten degrees, with tools/analysis/cutoff.py.

Run: python cutoff_grid.py   (about an hour on ten cores)
Row by row from 80 S to 80 N, each from 180 W eastwards. From 70 degrees poleward it is written as 0,
because it is under the smallest rigidity worth tracing here.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[4] / "tools/analysis"))
from cutoff import allowed, cutoff  # noqa: E402

YEAR, STEP = 2026.0, 0.1


def one(place: tuple[int, int]) -> float:
    lat, lon = place
    if abs(lat) >= 70:
        return 0.0
    try:
        return round(cutoff(lat, lon, YEAR, STEP)["effective"], 2)
    except ValueError:  # outside the usual scan: look from 0.2 GV up
        rigidity = np.arange(0.2, 20, STEP)
        ok = allowed(rigidity, lat, lon, YEAR)
        if ok.all():
            return 0.2
        last = np.flatnonzero(~ok)[-1]
        return round(float(rigidity[last] + STEP - STEP * np.count_nonzero(ok[:last])), 2)


if __name__ == "__main__":
    places = [(lat, lon) for lat in range(-80, 81, 10) for lon in range(-180, 180, 10)]
    with ProcessPoolExecutor(10) as pool:
        values = list(pool.map(one, places, chunksize=4))
    text = "// Vertical cutoff rigidity (GV), 2026, IGRF-14 internal field. Made by source/cutoff_grid.py.\n"
    (HERE.parent / "cutoff.js").write_text(text + "export const CUTOFF = " + json.dumps(values) + ";\n")

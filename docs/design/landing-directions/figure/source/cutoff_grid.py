"""Writes ../data/cutoff.json: vertical cutoff rigidity every five degrees, for 2026, IGRF-14 internal field.

Run: python cutoff_grid.py
Same tracing as ../../instrument/source/cutoff_grid.py, on a grid twice as fine. Rows go from 65 S to 65 N,
each from 180 W eastwards. 0.2 means at or under the smallest rigidity traced.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "instrument/source"))
from cutoff_grid import cutoffs  # noqa: E402


def row(lat: int) -> list[float]:
    values = cutoffs([(lat, lon) for lon in range(-180, 180, 5)])
    print(lat, min(values), max(values), flush=True)
    return values


if __name__ == "__main__":
    quito = cutoffs([(-0.2, -78.45)])[0]
    print("Quito", quito, flush=True)
    assert abs(quito - 12.44) < 0.15
    with ProcessPoolExecutor(5) as pool:
        rows = list(pool.map(row, range(-65, 66, 5)))
    (HERE.parent / "data/cutoff.json").write_text(json.dumps({"south": -65, "west": -180, "step": 5, "quito": quito, "rows": rows}), newline="\n")
    print("written")

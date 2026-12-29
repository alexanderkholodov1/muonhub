"""Writes ../data/profile.json: the height of the ground across Ecuador along 0.2 degrees south, in metres.

Run: python profile.py <folder for the downloaded tiles>. Elevation: Terrain Tiles on AWS (zoom 9).
"""
import json
import math
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

LAT, WEST, EAST, POINTS, Z = -0.2, -80.6, -73.4, 480, 9
tiles = Path(sys.argv[1])
tiles.mkdir(exist_ok=True)
n = 2**Z
y = (1 - math.asinh(math.tan(math.radians(LAT))) / math.pi) / 2 * n
cache = {}
out = []
for i in range(POINTS):
    x = (WEST + (EAST - WEST) * i / (POINTS - 1) + 180) / 360 * n
    t = int(x)
    if t not in cache:
        f = tiles / f"{Z}_{t}_{int(y)}.png"
        if not f.exists():
            f.write_bytes(urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{t}/{int(y)}.png", timeout=60).read())
        a = np.asarray(Image.open(f).convert("RGB")).astype(float)
        cache[t] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    out.append(max(0, round(cache[t][int(y % 1 * 256), int(x % 1 * 256)])))
(Path(__file__).resolve().parent.parent / "data/profile.json").write_text(json.dumps({"west": WEST, "east": EAST, "lat": LAT, "metres": out}, separators=(",", ":")), newline="\n")
print(max(out), out[int((-78.43 - WEST) / (EAST - WEST) * POINTS)])

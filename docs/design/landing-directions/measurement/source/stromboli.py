"""Writes ../img/stromboli.png: how much rock a level line crosses in Stromboli, seen from the north-west.

Across: 1,900 m to the north-east (left) to 2,300 m to the south-west, 5 m a pixel. Down: height from 1,000 m to the sea, 2.5 m a pixel.
The metres of rock are red x 256 + green, minus 1,000 (negative outside the mountain, so its edge stays smooth). The shape is real: Terrain Tiles on AWS (EU-DEM, SRTM and others). Run: python stromboli.py
"""
import io
import math
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

Z, SIDE, LAT, LON = 14, 5, 38.7935, 15.2115
n = 2**Z
fx, fy = (LON + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(LAT))) / math.pi) / 2 * n
x0, y0 = int(fx) - SIDE // 2, int(fy) - SIDE // 2
dem = np.zeros((SIDE * 256, SIDE * 256), np.float32)


def tile(at):
    j, i = at
    with urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x0 + i}/{y0 + j}.png", timeout=20) as r:
        p = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"), np.float32)
    dem[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256] = p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768


with ThreadPoolExecutor(8) as pool:
    list(pool.map(tile, [(j, i) for j in range(SIDE) for i in range(SIDE)]))
m = 40075016.7 * math.cos(math.radians(LAT)) / n / 256
ground = gaussian_filter(np.maximum(dem, 0), 1)
cx, cy = (fx - x0) * 256, (fy - y0) * 256
c = math.sqrt(0.5)
across, along = np.meshgrid(np.arange(-1900, 2300, 5) + 2.5, np.arange(-3600, 3600, 5), indexing="ij")
# Looking south-east: `along` runs to the south-east, `across` to the south-west (the viewer's right).
X, Y = cx + (along * c - across * c) / m, cy + (along * c + across * c) / m
z = map_coordinates(ground, [Y, X], order=1, mode="constant")
heights = 1000 - (np.arange(400) + 0.5) * 2.5
top = z.max(1)
# A soft step at each surface: the length does not jump when a level line meets the next piece of ground.
rock = np.stack([np.clip((z - h) / 4 + 0.5, 0, 1).sum(1) * 5 for h in heights]).astype(np.float32)
rock = gaussian_filter(rock, 1.2)
out = np.where(heights[:, None] > gaussian_filter(top, 2)[None, :], (gaussian_filter(top, 2)[None, :] - heights[:, None]) * 8, rock)
print("summit", ground.max(), "most rock", rock.max(), "at 750 m", rock[100].max(), "at 850 m", rock[60].max())
i = np.unravel_index(z.argmax(), z.shape); print("summit across", across[i])
v = np.clip(out + 1000, 0, 65535).astype(np.uint16)
Image.fromarray(np.dstack([v >> 8, v & 255, v * 0]).astype(np.uint8), "RGB").save(Path(__file__).resolve().parent.parent / "img/stromboli.png", optimize=True)

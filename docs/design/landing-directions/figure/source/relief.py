"""Draws ../relief.webp: the Earth's relief and sea floor in the page's colours, 4096 x 2048, plate carree.

Run: python relief.py <folder for the downloaded tiles>
Elevation: Terrain Tiles on AWS (zoom 4), made from ETOPO1, SRTM, GMTED and others; see README.md for the credit.
"""
import math
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates

Z, W, H = 5, 4096, 2048
tiles = Path(sys.argv[1])
tiles.mkdir(exist_ok=True)
N = 2**Z


def get(t: tuple[int, int]) -> np.ndarray:
    f = tiles / f"{Z}_{t[0]}_{t[1]}.png"
    if not f.exists():
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{t[0]}/{t[1]}.png"
        f.write_bytes(urllib.request.urlopen(url, timeout=60).read())
    a = np.asarray(Image.open(f).convert("RGB")).astype(np.float32)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


with ThreadPoolExecutor(12) as pool:
    flat = list(pool.map(get, [(x, y) for y in range(N) for x in range(N)]))
merc = np.vstack([np.hstack(flat[i * N : (i + 1) * N]) for i in range(N)])

# Mercator to plate carree, at twice the size, then reduced: clean coasts.
w, h = W * 2, H * 2
lat = np.radians(90 - (np.arange(h) + 0.5) * 180 / h)
y = (1 - np.arcsinh(np.tan(np.clip(lat, -1.4844, 1.4844))) / math.pi) / 2 * N * 256 - 0.5
x = (np.arange(w) + 0.5) / w * N * 256 - 0.5
yy, xx = np.meshgrid(y, x, indexing="ij")
z = map_coordinates(merc, [yy, xx], order=1, mode="nearest").astype(np.float32)


def ramp(v: np.ndarray, stops: list[tuple[float, str]]) -> np.ndarray:
    at = [s[0] for s in stops]
    rgb = np.array([[int(s[1][i : i + 2], 16) for i in (1, 3, 5)] for s in stops], dtype=np.float32)
    return np.stack([np.interp(v, at, rgb[:, i]) for i in range(3)], -1).astype(np.float32)


sea = ramp(z, [(-7500, "#0b2a55"), (-5200, "#133f78"), (-3600, "#1f5596"), (-2200, "#3c74b1"), (-900, "#6d9ccb"), (-150, "#a9c8e2"), (0, "#c3d9ea")])
land = ramp(z, [(0, "#eceae3"), (400, "#e3ded2"), (1200, "#d6cab6"), (2400, "#c5ad90"), (3800, "#b8967a"), (5200, "#efece8")])
ice = ramp(z, [(0, "#eef3f7"), (3500, "#ffffff")])
south = np.degrees(lat)[:, None]
lon = (np.arange(w) + 0.5) / w * 360 - 180
outline = [(-73, 78.2), (-60, 82), (-32, 83.8), (-11, 81.6), (-17, 75), (-21, 70.3), (-31, 68), (-39, 65.4), (-42, 59.6), (-49, 60.6), (-54.5, 67), (-55, 70.5), (-61, 75.8), (-73, 76.2)]
canvas = Image.new("L", (w, h))
ImageDraw.Draw(canvas).polygon([((o + 180) / 360 * w, (90 - a) / 180 * h) for o, a in outline], fill=1)
greenland = (np.asarray(canvas) > 0) & (z > 60)
soft = np.clip(gaussian_filter(((south < -60) | greenland).astype(np.float32), 3), 0, 1)[..., None]
land = land * (1 - soft) + ice * soft

# Light from the north-west, stronger on land.
dy, dx = np.gradient(gaussian_filter(z, 1.0))
scale = 1 / 2400
shade = (-dx - dy) * scale
shade = np.clip(shade * -1, -1, 1)
m = np.clip((gaussian_filter(z, 0.6) + 8) / 16, 0, 1)[..., None]
rgb = sea * (1 - m) + land * m
k = np.where(z > 0, 0.55, 0.22)[..., None]
rgb = np.clip(rgb * (1 + k * np.tanh(shade * 2.2)[..., None]), 0, 255)
# A fine line on the coast, and one plain colour where the tiles end (85 degrees).
mask = gaussian_filter((z > 0).astype(np.float32), 1.1)
coast = np.clip(1 - np.abs(mask - 0.42) / 0.3, 0, 1)[..., None] * 0.55
rgb = rgb * (1 - coast) + np.array([24, 66, 118], dtype=np.float32) * coast
for cap, colour in ((south[:, 0] > 84, (31, 85, 150)), (south[:, 0] < -84, (242, 246, 250))):
    fade = np.clip((np.abs(south[:, 0]) - 82.5) / 1.5, 0, 1) * (cap | (np.sign(south[:, 0]) == (1 if colour[0] == 31 else -1)))
    rgb = rgb * (1 - fade[:, None, None]) + np.array(colour, dtype=np.float32) * fade[:, None, None]
img = Image.fromarray(rgb.astype(np.uint8)).resize((W, H), Image.LANCZOS)
out = Path(__file__).resolve().parent.parent / "relief.webp"
img.save(out, quality=86, method=6)
print(out.stat().st_size, z.min(), z.max())

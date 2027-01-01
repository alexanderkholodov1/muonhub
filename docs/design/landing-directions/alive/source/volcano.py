"""Writes ../data/volcano.webp and ../data/volcano-rock.webp: Cotopaxi seen from the west, and how much rock lies behind each point.

The shape is real (Terrain Tiles: SRTM and others). The light is calculated and each line is a profile of the ground, 90 m behind the one before.
The rock is measured along each line of sight through that shape. Run: python volcano.py [1 for a quick preview]
"""
import io
import math
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "data"
LAT, LON, Z, SIDE = -0.6806, -78.4377, 12, 5
n = 2**Z
fx = (LON + 180) / 360 * n
fy = (1 - math.asinh(math.tan(math.radians(LAT))) / math.pi) / 2 * n
x0, y0 = int(fx) - SIDE // 2, int(fy) - SIDE // 2
dem = np.zeros((SIDE * 256, SIDE * 256), np.float32)
def tile(at):
    j, i = at
    with urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x0 + i}/{y0 + j}.png", timeout=20) as r:
        p = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"), np.float32)
    dem[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256] = p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768


with ThreadPoolExecutor(8) as pool:
    list(pool.map(tile, [(j, i) for j in range(SIDE) for i in range(SIDE)]))
M = 40075016.7 * math.cos(math.radians(LAT)) / n / 256  # metres a pixel
cx, cy = (fx - x0) * 256, (fy - y0) * 256
r = 40
peak = np.unravel_index(dem[int(cy) - r:int(cy) + r, int(cx) - r:int(cx) + r].argmax(), (2 * r, 2 * r))
py, px = int(cy) - r + peak[0], int(cx) - r + peak[1]
print("summit", dem[py, px], "m, pixel", round(M, 1), "m")


def smooth(a, k):
    for axis in (0, 1):
        a = sum(np.roll(a, s, axis) * w for s, w in zip(range(-k, k + 1), np.hanning(2 * k + 3)[1:-1] / np.hanning(2 * k + 3).sum()))
    return a


dem = smooth(dem, 1)
S = 2  # finer ground, for the grain
big = np.asarray(Image.fromarray(dem).resize((dem.shape[1] * S, dem.shape[0] * S), Image.BICUBIC))
m = M / S
ground = big
gy, gx = np.gradient(ground, m)
sun = np.array([0.10, -0.93, 0.40]); sun /= np.linalg.norm(sun)  # from the north, low: x east, y south, z up
lit = np.clip((-gx * sun[0] - gy * sun[1] + sun[2]) / np.sqrt(gx**2 + gy**2 + 1), 0, 1)
# Cast shadows: step towards the Sun and see whether the ground rises above its ray.
shade = np.ones_like(big)
flat = sun[:2] / np.linalg.norm(sun[:2]); rise = sun[2] / np.linalg.norm(sun[:2])
for k in range(3, 260, 3):
    dx, dy = int(round(flat[0] * k)), int(round(flat[1] * k))
    over = np.roll(big, (-dy, -dx), (0, 1)) - (big + k * m * rise)
    shade = np.minimum(shade, np.clip(1 - over / 40, 0, 1))
shade = smooth(shade, 2)
snow = np.clip((big - 5000) / 130, 0, 1)[..., None]
light = (lit * shade)[..., None]
dark, mid, warm = np.array([0.02, 0.075, 0.20]), np.array([0.10, 0.27, 0.50]), np.array([0.93, 0.60, 0.38])
q = np.clip(light * 1.25, 0, 1)
rock = np.where(q < 0.55, dark + (mid - dark) * q / 0.55, mid + (warm - mid) * np.clip((q - 0.55) / 0.45, 0, 1) ** 1.3)
ice = np.array([0.30, 0.47, 0.72]) + (np.array([1.0, 0.95, 0.88]) - np.array([0.30, 0.47, 0.72])) * np.clip(light * 1.2, 0, 1) ** 1.2
colour = rock * (1 - snow) + ice * snow

# The view: one column of the picture is one direction; along it the ground is projected and the nearest wins.
W, H, SS = 1800, 860, 1 if len(sys.argv) > 1 else 2
w, h = W * SS, H * SS
DIST, EYE, FOV = 11500, 4050, math.radians(35)
ox, oy = px * S - DIST / m * 0.94, py * S + DIST / m * 0.34
base = math.atan2(py * S - oy, px * S - ox)
f = (w / 2) / math.tan(FOV / 2)
HORIZON = int(h * 0.93)
s = np.geomspace(1500, 22500, 1900).astype(np.float32)
rgb = np.zeros((h, w, 3), np.float32); depth = np.zeros((h, w), np.float32); rockm = np.zeros((h, w // 4), np.float32)
tall = np.zeros((h, w), np.float32)
rowsY = np.arange(h)
tan = (HORIZON - rowsY) / f
sl = np.linspace(4000, 20000, 640, dtype=np.float32)
eye = max(EYE, float(big[int(oy), int(ox)]) + 60)


def sample(a, x, y):
    x = np.clip(x, 0, a.shape[1] - 2); y = np.clip(y, 0, a.shape[0] - 2)
    i, j = x.astype(int), y.astype(int); u, v = x - i, y - j
    if a.ndim == 3: u, v = u[:, None], v[:, None]
    return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v


for c in range(w):
    a = math.atan((c - w / 2) / f); ang = base + a
    X, Y = ox + math.cos(ang) * s / m, oy + math.sin(ang) * s / m
    slope = (sample(ground, X, Y) - eye) / (s * math.cos(a))
    top = np.maximum.accumulate(slope)
    k = np.searchsorted(top, tan)
    hit = k < len(s)
    kk = k[hit]
    rgb[hit, c] = sample(colour, X[kk], Y[kk]); depth[hit, c] = s[kk]
    tall[hit, c] = s[kk] * math.cos(a)
    if c % 4 == 0:
        z = sample(big, ox + math.cos(ang) * sl / m, oy + math.sin(ang) * sl / m)
        rockm[:, c // 4] = (z[None, :] > eye + tan[:, None] * sl[None, :] * math.cos(a)).sum(1) * (sl[1] - sl[0])
step = np.abs(np.gradient(tall, axis=0)) + np.abs(np.gradient(tall, axis=1)) + 1e-3
for every, width, strength in ((90, 0.75 * SS, 0.34),):
    d = np.abs((tall / every + 0.5) % 1 - 0.5) * every / step
    line = np.clip(width - d, 0, 1) * np.clip(every / step / (3 * SS), 0, 1) * strength
    rgb = rgb * (1 - line[..., None]) + np.array([1.0, 0.93, 0.84]) * line[..., None]
haze = (1 - np.exp(-np.clip(depth - 3000, 0, None) / 30000))[..., None]
haze_c = np.array([0.62, 0.74, 0.88])
rgb = rgb * (1 - haze) + haze_c * haze
rgb = np.clip(rgb, 0, None)
alpha = (depth > 0).astype(np.float32)
out = np.dstack([np.clip(rgb, 0, 1) ** (1 / 1.12), alpha])
out[..., :3] *= alpha[..., None]
out = out.reshape(H, SS, W, SS, 4).mean((1, 3))
out[..., :3] /= np.maximum(out[..., 3:], 1e-3)
Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA").save(OUT / "volcano.webp", quality=84, method=6)
small = rockm.reshape(215, h // 215, 450, w // 4 // 450).mean((1, 3))
print("rock, km:", small.max() / 1000)
Image.fromarray(np.clip(small / 40, 0, 255).astype(np.uint8), "L").save(OUT / "volcano-rock.png", optimize=True)  # 40 m a level

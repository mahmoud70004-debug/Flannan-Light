"""Draws the grain of the store into public/assets/textures/*.webp.  python grain.py <out dir>

As in tools/below/grain.py: red and green are the slope of the surface, blue how light it is. All of them repeat.
  hewn     stone that was squared with a punch: pits in rows, chips, salt
  timber   long grain up the picture, checks, a knot here and there, two saws' worth of scratches
  rust     plate iron: hammer, scale, pits
  hessian  a coarse weave, with slubs in it
"""
import os
import sys

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, '..', 'below', 'grain.py')).read().split('# --- strata')[0]
exec(compile(src, 'grain', 'exec'))  # its brushes, not its pictures

y, x = np.mgrid[0:N, 0:N]
grit = cloud(0.7, 0.7)

# --- hewn
d1, d2, i = cells(1300, 0.6)
pit = np.exp(-(d1 / 2.6) ** 2) * (rng.random(1300)[i] > 0.55)
rows = np.sin((x * 5 + y * 9) / N * 2 * np.pi * 3 + cloud(40, 40) * 1.2)
chip1, chip2, j = cells(60)
facet = rng.normal(size=60)[j] * np.clip((chip2 - chip1) / 9, 0, 1)
crack = np.exp(-(np.abs(warp(cloud(50, 22), cloud(12, 12) * 5, cloud(12, 12) * 5)) / 0.035) ** 2)
h = facet * 0.8 - pit * 0.75 + rows * 0.16 + cloud(3, 3) * 0.35 + cloud(12, 12) * 0.6 + grit * 0.25 - crack * 1.3
salt = np.clip(cloud(20, 9) - 1.2, 0, 1) * (grit > 0)
save('hewn', h, 0.57 + 0.085 * cavity(h, 5) + 0.06 * cavity(h, 22) + 0.05 * grit + 0.06 * cloud(50, 50) + 0.16 * salt - 0.12 * crack, 0.40)

# --- timber
kn = np.zeros((N, N))
bend = cloud(50, 90) * 5
for _ in range(5):
    cx, cy = rng.uniform(0, N, 2)
    dx = (x - cx + N / 2) % N - N / 2
    dy = (y - cy + N / 2) % N - N / 2
    r = np.hypot(dx, dy * 0.45)
    bend += dx / (np.abs(dx) + 7) * 17 * np.exp(-(r / 30) ** 2)
    kn = np.maximum(kn, np.exp(-(r / 7) ** 2))
ring = warp(cloud(2.2, 80) * 0.7 + cloud(6, 120) * 0.8, bend, bend * 0)
fine = warp(cloud(0.7, 22), bend, bend * 0)
check = np.exp(-(np.abs(warp(cloud(9, 90), bend, bend * 0)) / 0.05) ** 2) * (cloud(30, 40) > 0.3)
saw = np.sin(y / N * 2 * np.pi * 61 + cloud(60, 20) * 2) * np.clip(cloud(60, 50), 0, 1)
h = ring * 0.7 + fine * 0.55 - check * 1.8 + saw * 0.12 - kn * 0.8
save('timber', h, 0.50 + 0.13 * cavity(h, 4) + 0.09 * ring + 0.05 * fine - 0.20 * check - 0.18 * kn + 0.04 * cloud(40, 90), 0.34)

# --- rust
d1, d2, i = cells(240)
dent = np.clip((d2 - d1) / 16, 0, 1) ** 0.5
scale = np.clip(cloud(9, 9) * 0.8 + cloud(3, 3) * 0.5, 0, 2)
d1, _, i = cells(1700)
pit = np.exp(-(d1 / 1.5) ** 2) * (rng.random(1700)[i] > 0.5)
h = dent * 0.5 + scale * 0.9 - pit * 1.0 + grit * 0.18
run = np.clip(cloud(5, 60), 0, 2)
save('rust', h, 0.50 + 0.12 * cavity(h, 5) - 0.07 * scale + 0.05 * grit - 0.05 * run + 0.06 * cloud(40, 40), 0.36)

# --- hessian
k = 2 * np.pi * 56 / N
wob = cloud(24, 24) * 1.3
u = np.sin((x + wob) * k)
v = np.sin((y + warp(wob, wob * 9, wob * 9)) * k)
over = np.sign(np.sin((x + wob) * k / 2) * np.sin((y + wob) * k / 2))
slub = np.clip(cloud(20, 1.6) - 1.4, 0, 1) + np.clip(cloud(1.6, 20) - 1.4, 0, 1)
h = np.where(over > 0, np.abs(u), np.abs(v)) * 0.9 + slub * 0.8 + grit * 0.15 + cloud(30, 30) * 0.3
save('hessian', h, 0.52 + 0.13 * cavity(h, 4) + 0.12 * slub + 0.04 * grit + 0.06 * cloud(50, 50) - 0.10 * np.clip(cloud(26, 26) - 1, 0, 1), 0.34)

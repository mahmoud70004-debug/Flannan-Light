"""Draws the grain of what lies under the light into public/assets/textures/*.webp.  python grain.py <out dir>

One file is one surface: red and green are the slope of it, blue how light it is. All of them repeat.
  strata  the walls: fibres that go round the way (up the picture), pebbles in them, grit, small wet points
  soil    underfoot: earth, small stones, bits of root
  hide    the pale stuff, and the skin of the one that sits there: pores, fine creases, stains
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

out = sys.argv[1]
N = 512
rng = np.random.default_rng(1899)


def cloud(sx, sy, seed_shape=None):
    """Smooth noise that repeats, blotches sx wide and sy high, about 0 with a spread of 1."""
    x = gaussian_filter(rng.normal(size=(N, N)), (sy, sx), mode='wrap')
    return (x - x.mean()) / x.std()


def warp(a, dx, dy):
    y, x = np.mgrid[0:N, 0:N]
    return a[(y + dy.astype(int)) % N, (x + dx.astype(int)) % N]


def cells(n, squash=1.0):
    """Distance to the nearest point and to the next, and which it was; repeating."""
    p = rng.uniform(0, N, (n, 2))
    k = np.concatenate([p + [i * N, j * N] for i in (-1, 0, 1) for j in (-1, 0, 1)]) * [1, squash]
    y, x = np.mgrid[0:N, 0:N]
    d, i = cKDTree(k).query(np.stack([x.ravel(), y.ravel() * squash], 1), k=2)
    return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N), (i[:, 0] % n).reshape(N, N)


def hairs(n, length, across, width, curl=0.10):
    """Fine threads laid over the rest; `across`: 0 up the picture, 1 any way."""
    a = np.zeros((N, N))
    for _ in range(n):
        x, y = rng.uniform(0, N, 2)
        t = rng.normal(0, 0.25 + across * 1.6) + np.pi / 2
        g = rng.uniform(0.4, 1)
        for _ in range(int(length * rng.uniform(0.4, 1.4))):
            t += rng.normal(0, curl)
            x += np.cos(t)
            y += np.sin(t)
            a[int(y) % N, int(x) % N] = max(a[int(y) % N, int(x) % N], g)
    return np.clip(gaussian_filter(a, width, mode='wrap') * (2.2 + 3 * width), 0, 1)


def save(name, height, light, steep):
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * steep
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * steep
    k = 1 / np.sqrt(1 + gx ** 2 + gy ** 2)
    img = np.stack([0.5 - gx * k * 0.5, 0.5 - gy * k * 0.5, np.clip(light, 0, 1)], -1)
    p = os.path.join(out, name + '.webp')
    Image.fromarray((img * 255).round().astype(np.uint8)[::-1]).save(p, quality=86, method=6)
    print(name, os.path.getsize(p) // 1024, 'KB', 'light', light.mean().round(3), light.std().round(3))


def cavity(h, s):
    """Light on what stands out, dark in what does not."""
    return np.tanh((h - gaussian_filter(h, s, mode='wrap')) / (h.std() * 0.9))


# --- strata
bend = cloud(60, 60) * 7
fib = warp(cloud(1.1, 26) * 0.55 + cloud(2.4, 60) * 0.7 + cloud(7, 90) * 0.55, bend, bend * 0)
ropes = np.abs(warp(cloud(4.5, 70), bend, bend * 0))
d1, d2, i = cells(420, 0.55)
stone = np.clip(1 - (d1 / 8.5) ** 2, 0, 1) * (rng.random(420)[i] > 0.62) * np.clip((d2 - d1) / 3, 0, 1)
grit = cloud(0.7, 0.8)
h = fib * 0.55 - np.exp(-(ropes / 0.10) ** 2) * 1.1 + stone * 2.4 + grit * 0.28 + cloud(14, 20) * 0.5
thread = hairs(190, 110, 0.05, 0.55)
h = h + thread * 1.1
wet = (grit > 2.35) * 1.0
L = 0.46 + 0.20 * cavity(h, 5) + 0.10 * cavity(h, 18) + 0.055 * grit + 0.10 * stone + 0.13 * thread + 0.05 * cloud(30, 60)
save('strata', h, L + gaussian_filter(wet, 0.6, mode='wrap') * 1.2, 0.42)

# --- soil
d1, d2, i = cells(900)
size = rng.random(900)[i]
stone = np.clip(1 - (d1 / (3 + 7 * size)) ** 2, 0, 1) ** 0.6 * (size > 0.45) * np.clip((d2 - d1) / 2.5, 0, 1)
b1, b2, j = cells(70)
clod = np.clip((b2 - b1) / 14, 0, 1) ** 0.6
grit = cloud(0.7, 0.7)
h = clod * 1.1 + stone * 1.7 + grit * 0.35 + cloud(3, 3) * 0.45 + cloud(16, 16) * 0.5
thread = hairs(330, 46, 1.0, 0.55, 0.22)
h = h + thread * 1.0
L = 0.42 + 0.20 * cavity(h, 4) + 0.10 * cavity(h, 16) + 0.05 * grit + 0.12 * stone * (0.4 + size) + 0.12 * thread
save('soil', h, L, 0.40)

# --- hide
a = np.abs(warp(cloud(16, 5), cloud(30, 30) * 5, cloud(30, 30) * 5))
b = np.abs(warp(cloud(7, 2.4), cloud(20, 20) * 4, cloud(20, 20) * 4))
d1, d2, i = cells(1500)
pore = np.exp(-(d1 / 1.7) ** 2) * (rng.random(1500)[i] > 0.35)
wart = np.clip(1 - (d1 / 4.6) ** 2, 0, 1) * (rng.random(1500)[i] > 0.90)
grit = cloud(0.8, 0.8)
h = -np.exp(-(a / 0.16) ** 2) * 1.3 - np.exp(-(b / 0.14) ** 2) * 0.6 - pore * 1.2 + wart * 1.8 + grit * 0.22 + cloud(5, 5) * 0.35 + cloud(24, 24) * 0.4
L = 0.62 + 0.17 * cavity(h, 5) + 0.05 * grit + 0.07 * cloud(22, 34) + 0.05 * cloud(60, 60) - 0.10 * pore
save('hide', h, L, 0.36)

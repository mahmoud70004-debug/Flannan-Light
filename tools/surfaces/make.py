"""Turns scanned surfaces from Poly Haven (CC0) into the few the light is built of.  python make.py <downloads> <out dir>

Each comes out as the game's own grain does (tools/store/grain.py): red and green are the slope of the surface, blue how
light it is. The colour of the scan is thrown away, its big stains are evened out so that it does not show where it
repeats, and every one is brought to the lightness the rooms were lit for. That is what makes them one family.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

src, out = sys.argv[1:3]
N = 512
# name: scan, mean, spread, how much of the shade in the hollows, slope, evened over
SET = {
    'masonry': ('seaworn_sandstone_brick', .74, .105, .8, 1.0, 60),
    'bricks': ('stone_brick_wall_001', .47, .125, .9, 1.0, 60),
    'flagstone': ('monastery_stone_floor', .49, .125, .9, .9, 60),
    'planks': ('weathered_planks', .47, .12, .9, 1.0, 40),
    'plaster': ('white_rough_plaster', .74, .075, .7, .8, 40),
    'rough': ('rusty_metal_04', .37, .06, .6, .7, 40),
    'burlap': ('hessian_230', .50, .10, .9, 1.0, 60),
    'linen': ('rough_linen', .70, .06, .9, 1.0, 60),
    'wool': ('poly_wool_herringbone', .42, .08, .9, 1.0, 60),
    'timber': ('rough_wood', .47, .10, .9, 1.0, 60),
    'iron': ('rust_coarse_01', .40, .055, .6, .8, 40),
    'stone': ('rock_boulder_dry', .48, .11, .9, 1.0, 60),
    'rock': ('rock_face_03', .47, .13, .9, 1.0, 70),
    'island_turf': ('withered_grass', .46, .12, .9, .9, 60),
}


def load(n, k):
    p = os.path.join(src, f'{n}_{k}.jpg')
    return np.asarray(Image.open(p).convert('RGB').resize((N, N), Image.LANCZOS), float) / 255 if os.path.exists(p) else None


def blur(a, r):
    f = np.fft.fftfreq(N) * N
    k = np.exp(-(f[:, None] ** 2 + f[None] ** 2) * 2 * (np.pi * r / N) ** 2)
    return np.fft.ifft2(np.fft.fft2(a) * k).real


for name, (scan, mean, spread, hollow, steep, even) in SET.items():
    d, n, ao = load(scan, 'diff'), load(scan, 'nor'), load(scan, 'ao')
    t = d @ [.3, .59, .11]
    if ao is not None:
        t *= 1 - hollow * (1 - ao[..., 0])
    t -= blur(t, even) * .85
    t = (t - t.mean()) / t.std()
    t = np.tanh(t / 2.6) * 2.6
    t = np.clip(mean + spread * t, .03, 1)
    s = np.clip((n[..., :2] - .5) * steep + .5, 0, 1)
    o = Image.fromarray(np.round(np.dstack([s, t]) * 255).astype(np.uint8))
    o.save(os.path.join(out, name + '.webp'), quality=82, method=6)
    print(name, scan, round(t.mean(), 3), os.path.getsize(os.path.join(out, name + '.webp')) // 1024, 'KB')

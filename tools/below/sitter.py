"""Sculpts the one that sits in the tunnel into public/assets/models/sitter.glb.  python sitter.py <out dir>

Two meshes round one origin, the middle of its head: `head`, which turns, and `body`, which never does.
It faces +Z. The eyes are not here: they are made in the game (src/game/story/sitter.ts) at `eyeL` and `eyeR`.
"""
import os
import sys

import numpy as np

from kit import F, V, cap, crumbs, ell, fbm, grad, mesh, noise, openness, rot, sd, ss, su, thin, write_glb

out = sys.argv[1]
Q = float(os.environ.get('Q', 1))
rng = np.random.default_rng(72)
EYES = [V(-0.345, 0.335, 0.47), V(0.335, 0.285, 0.48)]
BALL = [0.178, 0.160]


def skull(p):
    d = ell(p, (0.03, 0.50, -0.16), (0.70, 0.74, 0.76))
    d = su(d, ell(p, (0, -0.32, -0.02), (0.88, 0.60, 0.70)), 0.35)
    for s in (-1, 1):  # the temples have fallen in
        d = sd(d, ell(p, (s * 0.86, 0.36, 0.22), (0.20, 0.24, 0.30)), 0.25)
    d = su(d, ell(p, (0, -0.66, 0.06), (0.52, 0.36, 0.56)), 0.25)
    for s in (-1, 1):  # cheeks pushed up by the grin
        d = su(d, ell(p, (s * 0.60, -0.02, 0.32), (0.24, 0.20, 0.24)), 0.2)
    return d


def front(x, y):
    """How far forward the bare face comes at x, y."""
    z = np.linspace(1.1, -0.4, 300)
    q = np.stack([np.full(300, x), np.full(300, y), z], 1).astype(F)
    i = np.where(skull(q) < 0)[0]
    return float(z[i[0]]) if len(i) else 0.0


def gape(p):
    """Signed distance, roughly, to the outline of the mouth as seen from the front."""
    x = np.abs(p[:, 0]) / 0.80
    mid = -0.47 + 0.53 * x ** 2.2 + 0.035 * np.sin(p[:, 0] * 7 + 0.6)
    half = 0.335 * np.sqrt(np.clip(1 - x ** 2.4, 0, 1)) + 0.012
    side = np.maximum(np.abs(p[:, 0]) - 0.80, 0)
    return np.hypot(np.maximum(np.abs(p[:, 1] - mid) - half, 0), side) + np.minimum(np.abs(p[:, 1] - mid) - half, 0) * 0.8


WARTS = []
while len(WARTS) < 80:
    # in clusters, as mould comes
    a0, b0 = [(-1.15, 0.75), (0.9, 1.05), (2.4, 0.5), (1.55, 0.05), (-1.8, -0.1)][len(WARTS) % 5]
    a, b = rng.normal(a0, 0.36), rng.normal(b0, 0.26)
    n = V(np.sin(a) * np.cos(b), np.sin(b), np.cos(a) * np.cos(b))
    if n[2] > 0.45 and n[1] < 0.62:
        continue
    q = np.outer(np.linspace(1.4, 0, 400), n).astype(F) + V(0, 0.2, -0.1)
    i = np.where(skull(q) < 0)[0]
    if len(i):
        WARTS.append((q[i[0]], rng.uniform(0.014, 0.04) * (2.1 if rng.random() < 0.14 else 1)))


def spikes(top):
    """Teeth: long, uneven, hanging like something that has been dripping for a very long time."""
    n = 21 if top else 17
    res = []
    for i in range(n):
        x = -0.72 + 1.44 * (i + 0.5) / n + rng.uniform(-0.018, 0.018)
        u = abs(x) / 0.80
        mid = -0.47 + 0.53 * u ** 2.2
        half = 0.335 * np.sqrt(1 - u ** 2.4)
        room = 2 * half
        ln = room * (rng.uniform(0.42, 0.86) if top else rng.uniform(0.16, 0.42)) * (1 - 0.25 * u)
        y0 = mid + (half + 0.05 if top else -half - 0.05)
        y1 = y0 + (-ln - 0.05 if top else ln + 0.05)
        z = min(front(x, y0), front(x, y1) + 0.05) - 0.075
        r = rng.uniform(0.036, 0.055)
        res.append(((x, y0, z), (x + rng.uniform(-0.03, 0.03), y1, z - 0.02 + rng.uniform(-0.02, 0.03)), r))
    return res


UPPER, LOWER = spikes(True), spikes(False)


def teeth(p):
    d = np.full(len(p), 9.0, F)
    for a, b, r in UPPER + LOWER:
        m = (V(*a) + V(*b)) / 2
        near = (np.abs(p[:, 0] - m[0]) < 0.16) & (p[:, 2] > -0.2)
        if near.any():
            d[near] = su(d[near], cap(p[near], a, b, r, 0.006), 0.022)
    return d


def head(p):
    d = skull(p)
    front_side = ss(0.0, 0.25, p[:, 2])
    g = gape(p)
    # the lip: one thick rope of flesh the whole way round
    d = d - 0.055 * np.exp(-(np.maximum(g - 0.03, 0) / 0.05) ** 2) * front_side * (g > -0.05)
    # the skin is drawn into folds above and beside the grin
    d = d + 0.022 * np.cos(np.clip(g - 0.03, 0, 0.5) * 52) * np.exp(-((g - 0.18) / 0.11) ** 2) * front_side
    for c, r in zip(EYES, BALL):
        e = np.hypot(p[:, 0] - c[0], (p[:, 1] - c[1]) * 1.04)
        d = d + 0.016 * np.cos((e - r) * 62) * np.exp(-((e - r - 0.12) / 0.10) ** 2) * front_side
        d = d - 0.05 * np.exp(-((e - r - 0.055) / 0.04) ** 2) * front_side
        # bags under them, hanging in three folds
        bag = ell(p, c + V(0, -r - 0.07, 0.03), (r * 0.95, 0.09, 0.10))
        d = su(d, bag + 0.012 * np.cos((p[:, 1] - c[1]) * 95), 0.05)
    # hardly a nose
    d = su(d, ell(p, (0.005, 0.085, front(0, 0.08) - 0.01), (0.075, 0.085, 0.085)), 0.07)
    # brow and scalp: creases that run across, as if it had been surprised once and stayed so
    fore = ss(0.52, 0.66, p[:, 1]) * (1 - ss(0.95, 1.15, p[:, 1])) * front_side
    d = d + 0.013 * np.cos(p[:, 1] * 74 + 5 * np.abs(p[:, 0]) + 3 * noise(p, 2.0, 8)) * fore
    d = d + fbm(p, 2.2, 3) * 0.055 + fbm(p, 6.5, 6) * 0.022
    # a man's ears, and a man's size
    for s in (-1, 1):
        e = ell(p, (s * 0.80, 0.10, -0.12), (0.05, 0.062, 0.036), rot('y', s * 25))
        d = np.minimum(d, sd(e, ell(p, (s * 0.835, 0.10, -0.095), (0.03, 0.036, 0.02)), 0.01))
    for c, r in WARTS:
        near = np.linalg.norm(p - c, axis=1) < r * 3
        if near.any():
            d[near] = su(d[near], np.linalg.norm(p[near] - c, axis=1) - r, r * 0.7)
    for s in (-1, 1):
        d = sd(d, ell(p, (s * 0.034, 0.055, front(0, 0.06) + 0.05), (0.020, 0.032, 0.08)), 0.015)
    # sockets much too large for the eyes
    for c, r in zip(EYES, BALL):
        d = sd(d, ell(p, c + V(0, 0, 0.09), (r + 0.045, r + 0.05, r + 0.13)), 0.05)
    # and the mouth, hollow right back into the head
    d = sd(d, np.maximum(g, -(p[:, 2] + 0.05 - 0.25 * np.abs(p[:, 0]))), 0.03)
    return np.minimum(d, teeth(p))


def limb(p, pts, rad, k=0.12):
    d = np.full(len(p), 9.0, F)
    for a, b, r, s in zip(pts, pts[1:], rad, rad[1:]):
        d = su(d, cap(p, a, b, r, s), k)
    return d


def hand(p, at, to, spread, ln, r=0.035, n=5):
    """Fingers with a joint too many."""
    at, to, spread = V(*at), V(*to), V(*spread)
    d = ell(p, at, (0.13, 0.12, 0.13))
    for i in range(n):
        o = (i - (n - 1) / 2) / ((n - 1) / 2)
        k1 = at + spread * o * 0.55 + to * ln * 0.34 + V(0, 0.05, 0)
        k2 = at + spread * o * 0.95 + to * ln * 0.70
        k3 = at + spread * o * 1.05 + to * ln * (1.0 + 0.16 * np.cos(i * 2.1))
        d = su(d, limb(p, [at, k1, k2, k3], [r * 1.25, r * 1.15, r, r * 0.35], 0.03), 0.05)
    return d


ROOTS = []
for i in range(15):
    a = np.pi * (0.14 + 0.72 * (i + rng.uniform(0.2, 0.8)) / 15)
    r0, r1, r2 = 0.45, rng.uniform(1.0, 1.25), rng.uniform(1.5, 1.95)
    b = a + rng.uniform(-0.18, 0.18)
    c = b + rng.uniform(-0.3, 0.3)
    ROOTS.append(([(np.cos(a) * r0, 0.1 + np.sin(a) * r0, -0.75), (np.cos(b) * r1, 0.15 + np.sin(b) * r1 * 0.95, -0.55 + rng.uniform(-0.1, 0.12)),
                   (np.cos(c) * r2, 0.2 + np.sin(c) * r2 * 0.85, -0.35 + rng.uniform(-0.2, 0.35))], [0.15, rng.uniform(0.06, 0.10), 0.02]))


def body(p):
    d = ell(p, (0, -1.35, -0.72), (0.78, 0.66, 0.58))
    d = su(d, cap(p, (0, -0.45, -0.55), (0, -1.15, -0.65), 0.33, 0.45), 0.2)
    d = su(d, ell(p, (0, -0.05, -0.95), (0.62, 0.62, 0.30)), 0.25)
    d = d + 0.02 * np.cos(p[:, 1] * 38) * ss(-1.2, -0.6, p[:, 1])
    for s in (-1, 1):
        # one pair to sit by: the elbows stand higher than its eyes
        d = su(d, limb(p, [(s * 0.55, -1.05, -0.65), (s * 1.28, 0.62, -0.42), (s * 1.12, -1.05, 0.28)], [0.19, 0.105, 0.075]), 0.14)
        d = su(d, hand(p, (s * 1.12, -1.18, 0.33), (-s * 0.18, -0.55, 0.62), (0.26, 0, 0.06), 0.72), 0.06)
    # and one arm more, along the roof, with its fingers let down among the stone teeth
    d = su(d, limb(p, [(0.30, -0.5, -0.95), (0.98, 1.0, -0.72), (0.52, 1.50, 0.30), (-0.30, 1.52, 1.10)], [0.17, 0.12, 0.085, 0.075]), 0.12)
    d = su(d, hand(p, (-0.36, 1.50, 1.18), (-0.10, -0.86, 0.10), (0.34, 0, 0.20), 0.86, 0.042), 0.06)
    for pts, rad in ROOTS:
        d = su(d, limb(p, pts, rad, 0.06), 0.09)
    d = d + fbm(p, 2.4, 1) * 0.05 + noise(p, 9, 2) * 0.012
    # two feet, side by side, of the ordinary size
    for s in (-1, 1):
        c = V(s * 0.085 + 0.02, -1.735, 0.02)
        foot = su(ell(p, c + V(0, 0.01, 0.02), (0.042, 0.04, 0.12)), cap(p, c + V(0, 0.02, -0.07), c + V(0, 0.32, -0.16), 0.036, 0.05), 0.04)
        for i in range(5):
            foot = su(foot, ell(p, c + V((i - 2) * 0.017 * s, -0.012, 0.135 - 0.008 * i), (0.011, 0.012, 0.022)), 0.012)
        d = np.minimum(d, foot)
    return d


def paint(p, n, dist, reach, base, inside=None):
    o = openness(dist, p, n, reach)
    t = base + 0.10 * noise(p, 3.0, 2) + 0.07 * noise(p, 11, 4)
    t *= 0.20 + 0.80 * ss(0.12, 0.85, o)
    if inside is not None:
        t = inside(p, t)
    return np.stack([t, t, t, np.zeros_like(t)], 1)


def head_tones(p, t):
    d = teeth(p)
    g = gape(p)
    deep = ss(0.02, 0.16, np.maximum(d, 0) - 0.0) * (g < 0.0) * (p[:, 2] > -0.15)
    skin = skull(p)
    hollow = (g < -0.005) & (skin < -0.05) & (d > 0.012)
    t = np.where(hollow, 0.012, t * (1 - 0.8 * deep))
    t = np.where(d < 0.012, 0.95 - 0.25 * noise(p, 14, 3), t)
    for c, r in zip(EYES, BALL):
        e = np.linalg.norm(p - c, axis=1)
        t = np.where(e < r + 0.075, t * 0.10, t * (0.45 + 0.55 * ss(r + 0.06, r + 0.16, e)))
    return t


def part(name, dist, lo, hi, voxel, tris, reach, base, tones=None):
    v, f = mesh(dist, lo, hi, voxel / Q)
    v, f = crumbs(v, f, 60)
    v, f = thin(v, f, tris)
    v = v.astype(F)
    n = grad(dist, v, 0.012)
    g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if (g * n[f].mean(1)).sum() < 0:
        f = f[:, ::-1]
    return name, v, f, paint(v, n, dist, reach, base, tones), n


parts = [
    part('head', head, (-1.15, -1.15, -1.1), (1.15, 1.25, 0.95), 0.019, 15000, 0.22, 0.72, head_tones),
    part('body', body, (-2.2, -1.85, -1.45), (2.2, 2.05, 1.65), 0.034, 11000, 0.35, 0.50),
]
write_glb(os.path.join(out, 'sitter.glb'), parts, [('eyeL', EYES[0]), ('eyeR', EYES[1])])

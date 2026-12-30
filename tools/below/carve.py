"""Carves what lies under the light into public/assets/models/below.glb.  python carve.py <out dir>

Everything is in the tower's own space (see src/game/tunnel.ts, which holds the same way as a list of points).
Vertex colour: rgb is how light the stone is; alpha is how much of the faint light down there reaches it.
"""
import os
import sys

import numpy as np

from kit import F, V, cap, crumbs, ell, fbm, grad, mesh, noise, openness, pack, sd, ss, su, thin, write_glb

out = sys.argv[1]
Q = float(os.environ.get('Q', 1))

# x, floor y, z, half width, height
WAY = {
    'main': [(-15.0, -10.24, -7.83, 1.05, 2.6), (-17.6, -10.24, -7.83, 1.0, 2.5), (-20.2, -10.28, -8.6, 1.25, 2.5), (-24.5, -10.35, -9.6, 2.2, 3.1),
             (-27.8, -10.4, -10.9, 2.1, 2.95), (-29.0, -10.42, -11.4, 1.85, 2.75), (-30.8, -10.45, -12.2, 1.2, 2.4), (-32.9, -10.5, -14.2, 1.15, 2.4), (-33.6, -10.55, -17.4, 1.35, 2.6),
             (-33.7, -10.6, -20.6, 1.9, 3.3), (-33.8, -10.7, -23.6, 1.35, 2.7), (-34.0, -10.8, -26.6, 1.7, 2.7)],
    'sleep': [(-26.0, -10.35, -8.2, 1.15, 2.5), (-26.3, -10.3, -4.8, 0.95, 2.1), (-26.2, -10.2, -2.2, 1.35, 2.0)],
    'boots': [(-34.0, -10.8, -26.8, 1.5, 2.5), (-31.4, -10.8, -28.6, 1.0, 2.15), (-28.6, -10.75, -29.2, 1.5, 2.3)],
    'water': [(-34.0, -10.8, -26.6, 1.5, 2.5), (-35.6, -11.1, -29.4, 1.25, 2.3), (-37.0, -12.4, -32.6, 1.7, 2.8), (-37.8, -13.4, -36.0, 1.5, 1.3)],
}
HALL = V(-24.4, -10.35, -9.6)
SEAT = V(-31.75, -10.6, -20.6)  # where it sits
LOW = V(-39.6, -14, -38.2)
HIGH = V(-15.6, -6.3, 0.2)


def floor_at(p):
    """Height of the floor under a point, from the nearest stretch of the way."""
    best = np.full(len(p), 1e9, F)
    y = np.zeros(len(p), F)
    for pts in WAY.values():
        for a, b in zip(pts, pts[1:]):
            a, b = V(*a), V(*b)
            d = (b - a)[[0, 2]]
            t = np.clip(((p[:, [0, 2]] - a[[0, 2]]) @ d) / (d @ d), 0, 1)
            r = np.linalg.norm(p[:, [0, 2]] - a[[0, 2]] - t[:, None] * d, axis=1)
            near = r < best
            best[near] = r[near]
            y[near] = (a[1] + (b[1] - a[1]) * t)[near]
    return y


def run(p, a, b):
    """A squarish passage between two points."""
    a, b = V(*a), V(*b)
    d = (b - a)[[0, 2]]
    t = np.clip(((p[:, [0, 2]] - a[[0, 2]]) @ d) / (d @ d), 0, 1)
    r = np.linalg.norm(p[:, [0, 2]] - a[[0, 2]] - t[:, None] * d, axis=1)
    m = a + t[:, None] * (b - a)
    w, h = m[:, 3], m[:, 4]
    e = 0.55
    qx = r - w + e
    qy = np.abs(p[:, 1] - m[:, 1] - h / 2) - h / 2 + e
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - e


def slabs(p, size, seed):
    """Stone that has come away in blocks: the same depth all over one block, and a step to the next."""
    q = p / F(size) + noise(p, 0.9, seed)[:, None] * 0.35
    c = np.floor(q)
    h = np.sin(c @ V(127.1, 311.7, 74.7) + seed) * 43758.5453
    return h - np.floor(h)


rng = np.random.default_rng(1900)
TEETH = []
for x, z, n, spread in [(-24.4, -9.8, 10, 3.0), (-31.6, -13.0, 4, 1.0), (-33.5, -17.6, 9, 1.0), (-33.4, -20.4, 22, 1.7), (-33.9, -24.0, 5, 1.0), (-34, -26.6, 6, 1.3)]:
    for _ in range(n):
        a = rng.uniform(0, 2 * np.pi)
        r = spread * np.sqrt(rng.uniform(0, 1))
        TEETH.append((x + np.cos(a) * r, z + np.sin(a) * r, rng.uniform(0.35, 0.95), rng.uniform(0.07, 0.17)))


def air(p):
    d = np.full(len(p), 9.0, F)
    for pts in WAY.values():
        for a, b in zip(pts, pts[1:]):
            d = su(d, run(p, a, b), 0.35)
    # the hall of the bones, wide and low
    d = su(d, ell(p, HALL + V(0.3, 1.1, 0.2), (4.0, 2.0, 4.1)), 0.5)
    # its seat, a hollow in the wall
    d = su(d, ell(p, SEAT + V(0.35, 1.55, 0), (1.75, 1.95, 1.85)), 0.35)
    fl = floor_at(p)
    up = p[:, 1] - fl
    wall = ss(0.05, 0.7, up)
    rough = fbm(p, 0.55, 2) * 0.34 + (slabs(p, V(0.95, 0.62, 0.95), 1) - 0.5) * 0.34 + (slabs(p, V(0.45, 0.3, 0.45), 4) - 0.5) * 0.13
    d = d + rough * (0.12 + 0.88 * wall)
    # the ground is flat enough to walk on, with a drift of rubble along the walls
    ground = -(up - 0.02 - fbm(p, 0.7, 7) * 0.07 - noise(p, 2.4, 9) * 0.025)
    d = np.maximum(d, ground)
    for x, z, ln, r in TEETH:
        near = np.hypot(p[:, 0] - x, p[:, 2] - z) < 0.6
        if not near.any():
            continue
        q = p[near]
        # A tooth hangs from whatever roof is there, and narrows as it comes down
        tip = ceil_y[(x, z)] - ln
        k = np.clip((q[:, 1] - tip) / (ln + 0.25), 0, 1)
        out = np.hypot(q[:, 0] - x + 0.05 * np.sin(q[:, 1] * 9), q[:, 2] - z)
        d[near] = np.maximum(d[near], -np.where(q[:, 1] < tip, np.hypot(out, tip - q[:, 1]) + 0.001, out - r * 1.35 * k ** 1.3))
    return d


def ceilings():
    """Where the roof is over each tooth, measured before there are any teeth."""
    global TEETH
    keep, TEETH = TEETH, []
    y = np.linspace(-10, -6.8, 160)
    for x, z, *_ in keep:
        p = np.stack([np.full(160, x), y, np.full(160, z)], 1).astype(F)
        inside = air(p) < 0
        ceil_y[(x, z)] = y[np.where(inside)[0].max()] if inside.any() else -8
    TEETH = keep


ceil_y = {}
ceilings()


def shade(p, n, dist, base):
    up = p[:, 1] - floor_at(p)
    o = openness(dist, p, n, 0.9)
    tone = base + 0.16 * noise(p, 0.8, 3) + 0.10 * noise(p, 2.6, 5)
    tone *= 0.42 + 0.58 * ss(0.15, 0.9, o)
    tone *= 1 - 0.18 * ss(0.4, 0.0, up) * (n[:, 1] < 0.6)
    # the faint light: it lies in the first hall and about the mouth beyond it, and nowhere after
    hall = np.exp(-((p[:, 0] + 24.0) / 5.4) ** 4 - ((p[:, 2] + 9.6) / 5.0) ** 4)
    mouth = np.exp(-(np.linalg.norm((p - V(-27.9, -9.6, -10.4)) / V(1.2, 1.9, 2.3), axis=1)) ** 2)
    beyond = ss(-28.4, -29.6, p[:, 0])
    glow = (0.15 * hall + 1.0 * mouth) * (1 - beyond) * ss(0.1, 0.85, o)
    return np.stack([tone, tone, tone, glow], 1)


def rock():
    # The surface is seen from inside: air is the solid as far as the mesher knows
    v, f = mesh(air, LOW, HIGH, 0.17 / Q)
    v, f = crumbs(v, f, 400)
    print('raw', len(f))
    v, f = thin(v, f, int(17000 * Q))
    c = v[f].mean(1)
    keep = (c[:, 0] < -16.62)
    v, f = pack(v, f[keep])
    n = -grad(air, v.astype(F))
    col = shade(v.astype(F), n, lambda p: -air(p), 0.62)
    return 'rock', v, face_in(v, f, n), col, None


def face_in(v, f, n):
    """Winds the whole mesh so that it faces along n. (Not each triangle for itself: at a sharp edge n is only a guess.)"""
    g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    return f[:, ::-1] if (g * n[f].mean(1)).sum() < 0 else f


def thing(name, dist, lo, hi, voxel, tris, base):
    v, f = mesh(dist, lo, hi, voxel / Q)
    v, f = crumbs(v, f, 30)
    v, f = thin(v, f, tris)
    n = grad(dist, v.astype(F))
    whole = lambda p: np.minimum(dist(p), -air(p))  # noqa: E731
    return name, v, face_in(v, f, n), shade(v.astype(F), n, whole, base), None


# What lies about in the hall. Looking in from the stair the bones are on his left (+z), as big as a boat's ribs.
def floor_y(x, z):
    return float(floor_at(V((x, 0, z)).reshape(1, 3))[0])


def bones(p):
    d = np.full(len(p), 9.0, F)
    y = -10.36
    # the spine, half sunk, and ribs that arch over from it
    d = np.minimum(d, cap(p, (-20.7, y + 0.10, -6.9), (-24.6, y + 0.16, -6.5), 0.15, 0.1) + noise(p, 7, 2) * 0.03)
    for i in range(7):
        s = i / 6
        x = -21.1 - 3.2 * s
        hgt = 1.62 * (1 - 0.42 * abs(s - 0.3) * 1.5)
        lean = 0.35 + 0.1 * s
        base = V(x, y + 0.1, -6.85 + 0.35 * s)
        for side, full in ((-1, True), (1, i % 3 != 1)):
            pts = []
            stop = 1.0 if full else 0.5
            for t in np.linspace(0, stop, 8):
                a = np.pi * t
                pts.append(base + V(-lean * np.sin(a), hgt * max(0.0, np.sin(a)) ** 0.8 * (1 - 0.1 * t), side * 0.62 * (1 - np.cos(a))))
            for a, b, t in zip(pts, pts[1:], np.linspace(0, 1, 7)):
                d = su(d, cap(p, a, b, 0.08 * (1 - 0.35 * t), 0.08 * (1 - 0.35 * t - 0.05)), 0.04)
    # a long bone, lying by itself
    d = np.minimum(d, su(cap(p, (-22.0, y + 0.08, -11.6), (-22.9, y + 0.1, -12.3), 0.06), ell(p, (-22.0, y + 0.08, -11.6), (0.12, 0.09, 0.1)), 0.05))
    return d


STONES = [(-20.9, -11.1, 0.42), (-23.1, -9.0, 0.3), (-26.2, -9.0, 0.44), (-25.9, -12.7, 0.6), (-28.1, -7.9, 0.5), (-25.0, -6.3, 0.36), (-24.0, -12.9, 0.36),
          (-30.3, -11.2, 0.26), (-34.4, -15.6, 0.34), (-34.9, -18.9, 0.3), (-35.1, -22.2, 0.42), (-32.9, -24.9, 0.36), (-35.2, -25.8, 0.5), (-32.4, -27.9, 0.3),
          (-20.0, -7.4, 0.24), (-24.2, -5.6, 0.22)]


def stones(p):
    d = np.full(len(p), 9.0, F)
    for i, (x, z, r) in enumerate(STONES):
        c = V(x, floor_y(x, z) + r * 0.42, z)
        near = np.linalg.norm(p - c, axis=1) < r * 2.2
        if not near.any():
            continue
        q = p[near]
        e = ell(q, c, (r, r * 0.78, r * (0.85 + 0.3 * ((i * 7) % 5) / 5)))
        # chopped by a few planes, so that it has faces
        for k in range(9):
            a = rng_dirs[(i * 9 + k) % len(rng_dirs)]
            e = np.maximum(e, (q - c) @ a - r * (0.62 + 0.16 * ((i + k * 3) % 4) / 3))
        d[near] = np.minimum(d[near], e)
    return d


rng_dirs = [d / np.linalg.norm(d) for d in np.random.default_rng(7).normal(size=(60, 3)).astype(F)]


def grub(p):
    """Something the length of a man, soft and in rings, and quite still. On the right, near the mouth."""
    d = np.full(len(p), 9.0, F)
    y = -10.36
    pts = [V(-24.3, y + 0.24, -11.85), V(-24.75, y + 0.30, -11.75), V(-25.25, y + 0.31, -11.85), V(-25.75, y + 0.27, -12.2), V(-26.1, y + 0.19, -12.7), V(-26.25, y + 0.1, -13.1)]
    rad = [0.27, 0.31, 0.31, 0.27, 0.19, 0.09]
    for a, b, r, s in zip(pts, pts[1:], rad, rad[1:]):
        d = su(d, cap(p, a, b, r, s), 0.1)
    along = (p - pts[0]) @ np.array([-0.88, 0, -0.47], F)
    return d + 0.022 * np.cos(along * 34) + noise(p, 6, 1) * 0.02


def shelf(p):
    """A bed cut out of the rock, worn to the shape of whoever lay in it."""
    y = floor_y(-26.4, -1.9)
    d = np.maximum(np.abs(p[:, 0] + 26.95) - 0.62, np.maximum(np.abs(p[:, 2] + 2.3) - 1.18, np.abs(p[:, 1] - y - 0.12) - 0.4)) + noise(p, 3, 2) * 0.04
    worn = su(ell(p, (-26.85, y + 0.62, -2.2), (0.27, 0.22, 0.72)), ell(p, (-26.85, y + 0.6, -3.12), (0.16, 0.17, 0.19)), 0.12)
    legs = su(cap(p, (-26.75, y + 0.6, -1.75), (-26.62, y + 0.6, -1.2), 0.13), cap(p, (-26.62, y + 0.6, -1.2), (-26.86, y + 0.62, -0.95 - 0.25), 0.11), 0.08)
    return sd(d, su(worn, legs, 0.1), 0.05)


def boots(p):
    """Eleven pairs, toes to the wall, as they would stand outside a bedroom door."""
    d = np.full(len(p), 9.0, F)
    for i in range(22):
        x = -29.95 + 0.255 * (i // 2) + 0.105 * (i % 2) + 0.012 * np.sin(i * 5)
        z = -30.02 + 0.02 * np.cos(i * 3)
        y = floor_y(x, z) + 0.01
        near = (np.abs(p[:, 0] - x) < 0.16)
        if not near.any():
            continue
        q = p[near]
        tall = 0.36 + 0.05 * np.sin(i // 2 * 2.3)
        slump = 0.05 * np.sin(i // 2 * 4.1)
        leg = cap(q, (x, y + 0.06, z + 0.07), (x + slump, y + tall, z + 0.09), 0.047, 0.057)
        leg = np.maximum(leg, -cap(q, (x + slump, y + tall - 0.03, z + 0.09), (x + slump * 1.2, y + tall + 0.12, z + 0.09), 0.043))
        foot = np.maximum(su(ell(q, (x, y + 0.045, z - 0.09), (0.047, 0.05, 0.10)), ell(q, (x, y + 0.045, z + 0.06), (0.044, 0.06, 0.07)), 0.05), y - q[:, 1])
        d[near] = np.minimum(d[near], su(leg, foot, 0.03))
    return d


parts = [
    rock(),
    thing('bones', bones, (-26.0, -10.7, -13.0), (-19.8, -8.2, -4.8), 0.055, 3600, 0.95),
    thing('stones', stones, (-36, -11.4, -28.8), (-19.4, -9.4, -5.0), 0.09, 1100, 0.86),
    thing('grub', grub, (-26.8, -10.7, -13.6), (-23.8, -9.6, -11.2), 0.05, 1300, 0.9),
    thing('shelf', shelf, (-27.8, -10.8, -3.8), (-26.1, -9.6, -0.9), 0.05, 1200, 0.72),
    thing('boots', boots, (-30.3, -11.0, -30.4), (-27.2, -10.2, -29.7), 0.02, 4200, 0.5),
]
write_glb(os.path.join(out, 'below.glb'), parts)

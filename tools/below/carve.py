"""Carves what lies under the light into public/assets/models/below.glb.  python carve.py <out dir>

Everything is in the tower's own space (see src/game/tunnel.ts, which holds the same way as a list of points).
Vertex colour: rgb is how light the stone is; alpha is the light that was never carried down there, worked out here.
`walk` is not drawn: it is the same way without its skin, for feet and shoulders.
"""
import os
import sys

import numpy as np
from scipy.spatial import cKDTree

from kit import F, V, cap, crumbs, ell, fbm, grad, mesh, noise, pack, rot, sd, ss, su, thin, unit, write_glb

out = sys.argv[1]
Q = float(os.environ.get('Q', 1))
ONLY = os.environ.get('ONLY', '').split(',') if os.environ.get('ONLY') else None
UP = V(0, 1, 0)
TURNS = 5  # times the grain of the wall repeats on its way round
TILE = 1.5

# x, floor y, z, half width, height
WAY = {
    'main': [(-15.0, -10.24, -7.83, 0.95, 2.35), (-17.6, -10.24, -7.83, 0.98, 2.35), (-20.2, -10.28, -8.6, 0.92, 2.25), (-22.3, -10.32, -9.2, 1.2, 2.5),
             (-24.5, -10.35, -9.7, 1.85, 2.95), (-27.0, -10.4, -10.5, 1.65, 2.8), (-29.0, -10.42, -11.4, 1.0, 2.35), (-30.8, -10.45, -12.2, 0.84, 2.15), (-32.9, -10.5, -14.2, 0.84, 2.15),
             (-33.6, -10.55, -17.4, 0.98, 2.3), (-33.7, -10.6, -20.6, 1.6, 3.05), (-33.8, -10.7, -23.6, 0.86, 2.15), (-34.0, -10.8, -26.6, 1.25, 2.45)],
    'sleep': [(-25.9, -10.38, -8.8, 0.94, 2.15), (-26.3, -10.3, -4.8, 0.88, 2.05), (-26.2, -10.2, -2.2, 1.3, 2.0)],
    'boots': [(-34.0, -10.8, -26.8, 1.1, 2.3), (-31.4, -10.8, -28.6, 0.82, 2.1), (-28.6, -10.75, -29.2, 1.45, 2.25)],
    'water': [(-34.0, -10.8, -26.6, 1.1, 2.3), (-35.6, -11.1, -29.4, 0.95, 2.15), (-37.0, -12.4, -32.6, 1.5, 2.8), (-37.8, -13.4, -36.0, 1.3, 1.3)],
}
SEAT = V(-31.75, -10.6, -20.6)  # where it sits
LOW = V(-39.6, -14, -38.2)
HIGH = V(-15.6, -6.6, 0.2)

SEGS = []
for _name, _pts in WAY.items():
    _s = {'main': 0, 'sleep': 60, 'boots': 90, 'water': 120}[_name]
    for _a, _b in zip(_pts, _pts[1:]):
        _ln = float(np.linalg.norm(V(*_b)[[0, 2]] - V(*_a)[[0, 2]]))
        SEGS.append((V(*_a), V(*_b), _s, _ln))
        _s += _ln


def frame(p, grain=False):
    """How a point lies to the way: signed distance to the bare tube, and from the nearest stretch of it s (along),
    lat (to the left of a man going in), up (above the floor), w and h."""
    d = np.full(len(p), 9.0, F)
    best = np.full(len(p), 1e9, F)
    o = np.zeros((len(p), 5), F)
    run = np.zeros(len(p), F)  # the same as s, but it does not stop at the corners
    for a, b, s0, ln in SEGS:
        e = (b - a)[[0, 2]] / ln
        q = p[:, [0, 2]] - a[[0, 2]]
        t = np.clip((q @ e) / ln, 0, 1)
        off = q - t[:, None] * e * ln
        r = np.linalg.norm(off, axis=1)
        m = a + t[:, None] * (b - a)
        w, h = m[:, 3], m[:, 4]
        up = p[:, 1] - m[:, 1]
        # an egg, a third of the way sunk into the floor
        k = np.hypot(r / w, (up - 0.40 * h) / (0.60 * h))
        di = (k - 1) * np.minimum(w, 0.6 * h)
        d = su(d, di, 0.3)
        near = di < best
        best[near] = di[near]
        side = np.sign(off @ V(e[1], -e[0]))
        o[near] = np.stack([s0 + t * ln, r * side, up, w, h], 1)[near]
        run[near] = (s0 + q @ e)[near]
    return (d, o, run) if grain else (d, o)


def on_way(s, name='main'):
    """The middle of the floor, s metres along; and the way it runs there."""
    i0 = {'main': 0, 'sleep': 60, 'boots': 90, 'water': 120}[name]
    end = max(s0 + ln for _, _, s0, ln in SEGS if i0 <= s0 < i0 + 29)
    s = min(max(s, 0.0), end - i0 - 0.01)
    for a, b, s0, ln in SEGS:
        if s0 <= s + i0 <= s0 + ln and (s0 >= i0) and (s0 < i0 + 29):
            t = (s + i0 - s0) / ln
            m = a + (b - a) * t
            f = unit(V(b[0] - a[0], 0, b[2] - a[2]))
            return m, f
    raise ValueError(s)


def left(f):
    """To the left of a man walking along f."""
    return V(f[2], 0, -f[0])


# ---------------------------------------------------------------------------- the skin of it

_r = np.random.default_rng(1900)
_g = np.stack(np.meshgrid(*[np.arange(a, b, 0.42) for a, b in zip(LOW - 1, HIGH + 1)], indexing='ij'), -1).reshape(-1, 3)
CLAY = cKDTree((_g + _r.uniform(-0.2, 0.2, _g.shape)).astype(F))


def rolls(p, s):
    """Folds that go right round, one behind another, as in a gullet."""
    bend = fbm(p, 0.6, 11)
    a = s * 2.15 + bend * 1.5 + noise(p, 1.7, 4) * 0.3
    b = s * 7.1 + bend * 5.0 + noise(p, 2.6, 6) * 0.7
    c = s * 15.0 + bend * 9.0 + noise(p, 4.0, 8) * 0.9
    fold = lambda x: np.abs(np.sin(np.pi * x))  # noqa: E731
    return (fold(a) ** 0.75 - 0.62) * 0.17 + (fold(b) - 0.6) * 0.045 + (fold(c) - 0.6) * 0.014


def clay(p):
    """Lumps pressed one against another, with a black crack all round each."""
    q = p + np.stack([noise(p, 1.4, 21), noise(p, 1.4, 22), noise(p, 1.4, 23)], 1) * 0.13
    dd, ii = CLAY.query(q, k=2)
    gap = (dd[:, 1] - dd[:, 0]).astype(F)
    size = np.sin(ii[:, 0] * 12.9898) * 0.5 + 0.5
    return (ss(0.0, 0.13, gap) * (0.6 + 0.5 * size) - 0.55) * 0.19 + noise(p, 5, 3) * 0.018


BOULDERS = []
for _s0, _a, _rad in [(2.2, 20, .34), (3.4, 163, .42), (4.4, 60, .26), (5.3, 175, .36), (6.1, 8, .5), (7.4, 150, .4), (8.6, 12, .62), (9.6, 170, .5), (10.2, 40, .4), (11.9, 5, .55), (12.6, 128, .42),
                      (13.6, 172, .4), (15.9, 14, .3), (17.0, 165, .3), (18.2, 50, .28), (19.4, 8, .3), (20.9, 170, .34), (22.4, 12, .36), (24.0, 172, .5), (26.6, 168, .42), (28.2, 10, .32), (29.6, 165, .36), (31.0, 20, .4)]:
    BOULDERS.append([_s0, _a, _rad, None])
CHOPS = [unit(d) for d in np.random.default_rng(7).normal(size=(97, 3)).astype(F)]


def boulders(p):
    d = np.full(len(p), 9.0, F)
    for i, (_, _, r, c) in enumerate(BOULDERS):
        if c is None:
            continue
        near = np.linalg.norm(p - c, axis=1) < r * 1.9
        if not near.any():
            continue
        q = p[near]
        e = ell(q, c, (r, r * 0.8, r * (0.85 + 0.35 * ((i * 7) % 5) / 5)))
        for k in range(10):
            e = np.maximum(e, (q - c) @ CHOPS[(i * 11 + k) % 97] - r * (0.55 + 0.2 * ((i + k * 3) % 4) / 3))
        d[near] = np.minimum(d[near], e + fbm(q, 3.0, i) * 0.03)
    return d


def ground(p, o):
    """Trodden down the middle, banked up with what has been pushed aside."""
    _, lat, _, w, _ = o.T
    x = np.abs(lat + 0.12 * noise(p * V(1, 0, 1), 0.5, 31)) / w
    bank = ss(0.42, 1.02, x) * (0.26 + 0.16 * noise(p * V(1, 0, 1), 0.9, 7))
    return 0.02 + bank + fbm(p * V(1, 0, 1), 0.8, 9) * 0.07


NESTS = []
BULGES = []  # a rounding of the rock wherever something lies close under it: (centre, radii, rotation)


def air(p, plain=False):
    d, o = frame(p)
    s, lat, up, w, h = o.T
    wall = ss(0.0, 0.55, up)
    if plain:
        d = d + 0.05 * wall
    else:
        low = ss(1.25, 0.35, up + 0.9 * noise(p, 0.5, 13)) * 0.85
        broad = ss(0.9, 1.9, w)
        low = np.maximum(low, broad * 0.7 * ss(-0.1, 0.5, noise(p, 0.45, 17)))
        skin = rolls(p, s) * (1.15 - 0.35 * broad) * (1 - low)
        lumpy = low > 0.02
        if lumpy.any():
            skin[lumpy] += (clay(p[lumpy]) * (1 + 0.5 * broad[lumpy])) * low[lumpy]
        d = d + (skin + fbm(p, 0.7, 2) * 0.16) * (0.15 + 0.85 * wall)
    for c, r, R in BULGES:
        near = np.linalg.norm(p - c, axis=1) < max(r) * 1.9
        if near.any():
            d[near] = -su(-d[near], ell(p[near], c, r, R), 0.3)
    for c, r, R in ([] if plain else NESTS):  # and none of it comes through a face
        near = np.linalg.norm(p - c, axis=1) < max(r) * 1.4
        if near.any():
            d[near] = np.minimum(d[near], ell(p[near], c, r, R))
    b = boulders(p)
    d = np.where(b < 1, -su(-d, b, 0.05), d)
    # its seat, a hollow in the wall
    d = su(d, ell(p, SEAT + V(0.35, 1.55, 0), (1.7, 1.95, 1.8)) + (0 if plain else rolls(p, np.linalg.norm(p - SEAT - V(0, 1.6, 0), axis=1)) * 0.8), 0.3)
    g = ground(p, o)
    if not plain:
        g = g + noise(p, 3.0, 5) * 0.02 + (0.28 + 0.42 * ss(0.4, 0.9, np.abs(lat) / w)) * clay(p)
    return np.maximum(d, -(up - g) * 0.9)


def strike(c, dirs, f=None, far=3.2, n=110):
    """How far from each point along each direction the rock is."""
    f = f or air
    c, dirs = np.atleast_2d(c).astype(F), np.atleast_2d(dirs).astype(F)
    t = np.linspace(0, far, n).astype(F)
    q = c[:, None] + dirs[:, None] * t[None, :, None]
    v = f(q.reshape(-1, 3)).reshape(len(c), n)
    hit = v > 0
    i = np.where(hit.any(1), hit.argmax(1), n - 1)
    return t[i]


def spot(s, deg, name='main', high=0.42):
    """A place on the wall: degrees from the right-hand floor, over the roof, to the left. Returns it and the way inward."""
    m, f = on_way(s, name)
    a = np.radians(deg)
    out_ = unit(-left(f) * np.cos(a) + UP * np.sin(a))
    c = m[:3] + UP * m[4] * high
    return c + out_ * strike(c, out_)[0], -out_, f


_at = [spot(b[0], b[1], high=0.3) for b in BOULDERS]
for _b, (_p, _in, _) in zip(BOULDERS, _at):
    _b[3] = _p - _in * _b[2] * 0.12


# ---------------------------------------------------------------------------- what stands about the way

def basis(z, roll=0.0, up=UP):
    """Columns x, y, z of something that faces z, turned about it by `roll` degrees."""
    z = unit(z)
    x = np.cross(up, z)
    x = unit(x) if np.linalg.norm(x) > 1e-3 else V(1, 0, 0)
    y = np.cross(z, x)
    a = np.radians(roll)
    return np.stack([x * np.cos(a) + y * np.sin(a), y * np.cos(a) - x * np.sin(a), z], 1).astype(F)


def collar(s, heavy, clear, top, thick, seed, name='main'):
    """A mouth: pale stuff that ran down and set round the way. `heavy`: 1 the weight of it on the right, -1 on the left."""
    m, f = on_way(s, name)
    L = left(f)
    r = np.random.default_rng(seed)
    n = 15
    pts, rad = [], []
    for i in range(n):
        a = np.radians(-28 + 236 * i / (n - 1))
        k = 0.5 + 0.5 * np.cos(a) * heavy  # 1 on the heavy side
        t = thick * (0.34 + 0.66 * k ** 1.3) * r.uniform(0.72, 1.28)
        if i % 4 == 2:
            t *= 0.66  # drawn in, like a neck
        t *= 1.25 if i in (0, n - 1) else 1
        x, y = np.cos(a) * (clear + t * 0.92), 0.42 * top + np.sin(a) * (0.58 * top + t * 0.9)
        pts.append(m[:3] - L * x + UP * max(y, 0.0) + f * r.uniform(-0.12, 0.12))
        rad.append(t)

    def dist(p):
        d = np.full(len(p), 9.0, F)
        near = np.linalg.norm(p - m[:3] - UP, axis=1) < 2.9
        q = p[near]
        if not len(q):
            return d
        e = np.full(len(q), 9.0, F)
        for i in range(n):
            j = min(i + 1, n - 1)
            e = su(e, ell(q, pts[i], (rad[i], rad[i] * 1.18, rad[i] * 0.95)), 0.045)
            if j > i:
                e = su(e, cap(q, pts[i], pts[j], rad[i] * 0.62, rad[j] * 0.62), 0.09)
        # wrinkled across, like the neck of something
        u = np.degrees(np.arctan2((q - m[:3]) @ UP - 0.42 * top, -((q - m[:3]) @ L)))
        e = e + 0.010 * np.cos(u * 1.25 + 5 * noise(q, 2.2, seed)) + fbm(q, 3.4, seed) * 0.035 + noise(q, 11, seed) * 0.010
        d[near] = e
        return d
    return dist, m, f


COLLARS = [collar(3.1, -1, 0.70, 1.92, 0.17, 5), collar(13.35, 1, 0.74, 1.98, 0.31, 12), collar(16.9, -1, 0.66, 1.88, 0.16, 23), collar(21.6, 1, 0.70, 1.92, 0.2, 31), collar(28.3, -1, 0.68, 1.9, 0.18, 44)]


def collars(p):
    d = np.full(len(p), 9.0, F)
    for c, _, _ in COLLARS:
        d = np.minimum(d, c(p))
    return d


def floor_at(q):
    """Puts points on the floor under them."""
    q = np.atleast_2d(q).astype(F)
    _, o = frame(q)
    top = np.stack([q[:, 0], q[:, 1] - o[:, 2] + 0.95, q[:, 2]], 1)
    y = strike(top, np.tile(-UP, (len(q), 1)), far=1.6, n=80)
    return top - UP * y[:, None]


def beside(s, lat, name='main'):
    m, f = on_way(s, name)
    return floor_at(m[:3] + left(f) * lat + UP * 0.6)[0]


def worm(at, r0, seed):
    """Goes into the ground and out of it. It has rings on it."""
    pts = [V(*a) for a in at]
    fine = [pts[0]]
    for i in range(len(pts) - 1):  # Catmull-Rom, so that it bends like a body
        a, b, c, d = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for t in np.linspace(0, 1, 6)[1:]:
            fine.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    run = np.cumsum([0] + [np.linalg.norm(b - a) for a, b in zip(fine, fine[1:])])

    def dist(p):
        d = np.full(len(p), 9.0, F)
        for i, (a, b) in enumerate(zip(fine, fine[1:])):
            near = np.linalg.norm(p - (a + b) / 2, axis=1) < 0.75
            if not near.any():
                continue
            q = p[near]
            t = np.clip(((q - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
            s = run[i] + (run[i + 1] - run[i]) * t
            r = r0 * (1 - 0.35 * s / run[-1])
            e = np.linalg.norm(q - a - t[:, None] * (b - a), axis=1) - r - 0.016 * np.abs(np.sin(s * 34)) ** 0.6 + 0.02
            d[near] = np.minimum(d[near], e)
        return d + noise(p, 7, seed) * 0.014
    return dist


def loops():
    m, f = on_way(11.15)
    L = left(f)
    g = m[:3]
    P = lambda lat, y, fwd=0.0: g + L * lat + UP * y + f * fwd  # noqa: E731
    # beyond the way in to the one who sleeps, and not across it
    one = worm([P(1.75, 0.05, 1.45), P(1.56, 0.55, 1.4), P(1.24, 0.88, 1.35), P(0.88, 0.60, 1.3), P(0.62, 0.10, 1.25), P(0.4, -0.22, 1.2)], 0.15, 3)
    two = worm([P(-0.42, -0.2, 0.2), P(-0.68, 0.16, 0.2), P(-1.02, 0.47, 0.05), P(-1.42, 0.42, -0.15), P(-1.8, 0.08, -0.4), P(-2.1, -0.15, -0.5)], 0.15, 4)
    m2, f2 = on_way(24.6)
    L2 = left(f2)
    R = lambda lat, y, fwd=0.0: m2[:3] + L2 * lat + UP * y + f2 * fwd  # noqa: E731
    tri = worm([R(1.3, 0.3, -0.9), R(0.98, 0.62, -0.5), R(0.86, 0.5, 0.0), R(0.86, 0.12, 0.45), R(0.8, -0.2, 0.7)], 0.12, 5)
    return lambda p: np.minimum(np.minimum(one(p), two(p)), tri(p))


worms = loops()


def post(at, tall, lean, r, seed):
    """A stalk, and a knob on the end of it no smaller than a head. It has no face."""
    at = V(*at)
    top = at + UP * tall + V(*lean)
    mid = at + UP * tall * 0.55 + V(*lean) * 0.2

    def dist(p):
        d = np.full(len(p), 9.0, F)
        near = np.linalg.norm((p - (at + top) / 2) * V(1, 0.45, 1), axis=1) < 0.8
        q = p[near]
        if len(q):
            e = su(cap(q, at - UP * 0.2, mid, r * 0.95, r * 0.5), cap(q, mid, top, r * 0.5, r * 0.62), 0.05)
            e = su(e, ell(q, top + UP * 0.05, (r * 1.28, r * 1.5, r * 1.3)), 0.07)
            e = e + 0.012 * np.abs(np.sin(q[:, 1] * 21 + 3 * noise(q, 2, seed))) + fbm(q, 4, seed) * 0.02
            d[near] = e
        return d
    return dist


POSTS = [post(beside(12.95, 1.0), 1.62, (0.05, 0, 0.06), 0.125, 1), post(beside(19.0, -0.74), 1.25, (0.02, 0, -0.03), 0.09, 2), post(beside(28.9, 0.86), 1.7, (0.05, 0, 0.0), 0.12, 3),
         post(beside(29.7, 1.02), 1.5, (0.0, 0, 0.08), 0.115, 4), post(beside(29.3, -0.9), 1.6, (-0.06, 0, 0.05), 0.12, 5)]
LATE = post(beside(12.0, -1.2), 1.58, (-0.04, 0, -0.05), 0.125, 6)


def posts(p):
    d = np.full(len(p), 9.0, F)
    for q in POSTS:
        d = np.minimum(d, q(p))
    return d


# ---------------------------------------------------------------------------- what is in the wall

def visage(p, kind):
    """A man's face, asleep; two units from the crown to the chin. kind 0: the mouth shut; 1: open; 2: very open."""
    ax = np.abs(p[:, 0])
    m = np.stack([ax, p[:, 1], p[:, 2]], 1)
    d = ell(p, (0, 0.18, -0.30), (0.66, 0.84, 0.80))
    d = su(d, ell(p, (0, -0.52 - 0.10 * kind, -0.12), (0.45, 0.44, 0.58)), 0.3)
    d = su(d, cap(m, (0.06, 0.27, 0.46), (0.40, 0.24, 0.30), 0.10, 0.09), 0.14)
    d = su(d, ell(m, (0.40, -0.14, 0.27), (0.16, 0.13, 0.15)), 0.12)
    d = sd(d, ell(m, (0.25, 0.07, 0.56), (0.17, 0.13, 0.17)), 0.10)
    d = sd(d, ell(m, (0.46, -0.42, 0.42), (0.13, 0.24, 0.15)), 0.16)  # hollow in the cheek
    d = su(d, ell(m, (0.245, 0.06, 0.35), (0.135, 0.105, 0.115)), 0.03)
    lid = p[:, 1] - 0.02 + 0.9 * (ax - 0.245) ** 2 * -1
    d = d + 0.024 * np.exp(-(lid / 0.016) ** 2) * ss(0.155, 0.12, np.abs(ax - 0.245)) * (p[:, 2] > 0.2)
    d = su(d, cap(p, (0, 0.24, 0.48), (0, -0.10, 0.64), 0.055, 0.085), 0.08)
    d = su(d, ell(m, (0.075, -0.12, 0.54), (0.055, 0.05, 0.07)), 0.04)
    d = sd(d, ell(m, (0.045, -0.165, 0.58), (0.024, 0.03, 0.06)), 0.02)
    if kind == 0:
        d = su(d, cap(m, (0, -0.36, 0.50), (0.17, -0.385, 0.42), 0.055, 0.02), 0.05)
        d = d + 0.035 * np.exp(-((p[:, 1] + 0.375 + 0.25 * ax ** 2) / 0.014) ** 2) * (ax < 0.21) * (p[:, 2] > 0.2)
    else:
        h = 0.13 + 0.13 * kind
        c = (0, -0.42 - 0.07 * kind, 0.42)
        d = su(d, ell(p, (0, c[1], 0.40), (0.23, h + 0.07, 0.13)), 0.07)
        d = sd(d, ell(p, c, (0.145, h, 0.42)), 0.05)
    # wrinkled where it has been a long time in the wet
    d = d + 0.014 * np.cos(p[:, 1] * 44 + 9 * ax ** 2 + 3 * noise(p, 2, 3)) * ss(0.34, 0.5, p[:, 1]) + fbm(p, 2.6, 5) * 0.045 + noise(p, 9, 2) * 0.014
    return d


FACES = []


def bury(s, deg, scale, roll, kind, out_=0.12, high=0.42, name='main'):
    at, inward, f = spot(s, deg, name, high)
    c = at - inward * scale * (0.42 - out_)
    R = basis(inward + V(0, -0.08, 0), roll)
    FACES.append((c, R, scale, kind))
    BULGES.append((c - inward * scale * 0.42, (0.86 * scale, 1.12 * scale, 0.72 * scale), R))
    NESTS.append((c + (R @ V(0, -0.02, -0.24) * scale).astype(F), (0.58 * scale, 0.90 * scale, 0.72 * scale), R))


# The first he may take for stone. One in the hall is as long as he is, and lies on its cheek.
bury(5.5, 25, 0.27, 24, 0, 0.42)
bury(9.4, 172, 0.98, 82, 1, 0.30, 0.36)
bury(11.9, 24, 0.33, -30, 0, 0.42, 0.5)
bury(15.6, 160, 0.27, 12, 1, 0.42)
for _s, _d, _k, _ro, _m in [(18.7, 168, .23, -14, 0), (19.15, 146, .26, 28, 1), (19.6, 176, .21, 60, 0), (19.5, 116, .25, 160, 2), (19.9, 34, .27, -22, 2), (20.35, 12, .22, 8, 0), (20.3, 66, .23, -130, 1), (20.75, 152, .27, 6, 2),
                            (21.0, 95, .24, 80, 0)]:
    bury(_s, _d, _k * 1.12, _ro, _m, 0.46)
bury(27.6, 158, 0.3, -20, 2, 0.42)
bury(2.6, 150, 0.3, 24, 1, 0.42, name='boots')


def hand(p, k=1.0):
    """The wrist at the origin, the fingers along +z, the palm down (-y). One joint too many."""
    d = su(cap(p, (0, 0.0, -0.42), (0, 0, -0.02), 0.052, 0.034), ell(p, (0, 0, 0.075), (0.052, 0.024, 0.072)), 0.03)
    for i in range(5):
        x = (i - 2) * 0.026
        a = V(x * 0.9, 0.002, 0.12)
        b = a + V(x * 0.35, 0.014 - 0.02 * k, 0.062 + 0.006 * np.sin(i * 2))
        c = b + V(x * 0.25, -0.030 * k, 0.058)
        e = c + V(x * 0.1, -0.052 * k, 0.040 - 0.022 * k)
        g = e + V(0, -0.045 * k, 0.012 - 0.02 * k)
        for u, v, r, q in [(a, b, .0125, .0105), (b, c, .0125, .0095), (c, e, .0115, .009), (e, g, .0105, .005)]:
            d = su(d, cap(p, u, v, r, q), 0.012)
    d = su(d, cap(p, (0.045, 0, 0.03), (0.085, -0.02, 0.10), 0.014, 0.010), 0.02)
    return d + noise(p, 26, 3) * 0.004


HANDS = []


def reach(s, deg, roll, k, droop, high=0.42, scale=1.35, out_=0.2, name='main'):
    at, inward, f = spot(s, deg, name, high)
    HANDS.append((at + inward * out_, basis(inward - UP * droop + f * 0.12, roll), scale, k))


reach(4.1, 172, 10, 0.9, 0.9, 0.5, out_=0.10)
reach(15.0, 6, 0, 0.55, 0.7, 0.52, out_=0.16)
reach(15.35, 172, 12, 0.35, 0.35, 0.5, out_=0.15)
reach(17.6, 14, -20, 0.8, 0.8, 0.55, out_=0.13)
reach(20.05, 165, 6, 0.5, 0.5, 0.55, out_=0.12)
reach(25.2, 10, 0, 0.7, 0.8, 0.5, out_=0.14)
reach(5.0, 80, 90, 0.6, 1.6, 0.42, out_=0.12, name='sleep')


# ---------------------------------------------------------------------------- the light that nobody carried

LAMPS = []


def lamp(s, lat, y, power, reach_, name='main'):
    m, f = on_way(s, name)
    LAMPS.append((m[:3] + left(f) * lat + UP * y, power, reach_))


# On the near side of every mouth, from above and to the right, so that each stands pale round its own dark
lamp(1.5, -0.35, 1.75, 0.42, 2.2)
lamp(10.9, -0.75, 2.35, 1.0, 3.3)
lamp(15.1, -0.2, 1.75, 0.34, 2.0)
lamp(19.9, -0.3, 1.8, 0.40, 2.2)
lamp(24.6, -0.2, 1.75, 0.34, 2.0)
lamp(26.9, -0.3, 1.9, 0.30, 2.3)
lamp(5.3, 0.3, 1.6, 0.22, 1.8, 'boots')


def solids(p):
    """Everything there is, for shadow and for crevices."""
    d = -air(p)
    d = np.minimum(d, collars(p))
    d = np.minimum(d, worms(p))
    return np.minimum(d, posts(p))


def shade(v, n, base, own=None, fine=0.10):
    """How light each point is, and how much of that light falls on it."""
    p = v.astype(F)
    f = solids if own is None else (lambda q: np.minimum(solids(q), own(q)))
    here = f(p)
    far = np.zeros(len(p), F)
    for h, k in [(0.05, .30), (0.12, .30), (0.28, .25), (0.6, .15)]:
        far += k * np.clip((f(p + n * h) - np.minimum(here, 0)) / h, 0, 1)
    ridge = np.clip(1 + (f(p - n * fine) - here) / fine, 0, 1)  # thin stone shows light along its edge
    t = base * (0.13 + 0.87 * ss(0.12, 0.95, far)) * (1 + 0.55 * ridge) + 0.10 * noise(p, 0.9, 3) + 0.05 * noise(p, 3.1, 5)
    t = np.clip(t, 0.02, 1)
    glow = np.zeros(len(p), F)
    for at, power, reach_ in LAMPS:
        to = at - p
        r = np.linalg.norm(to, axis=1)
        near = r < reach_ * 1.6
        if not near.any():
            continue
        q, l_, rr = p[near] + n[near] * 0.03, to[near] / r[near, None], r[near]
        lit = np.clip((n[near] * l_).sum(1) * 0.85 + 0.12, 0, 1)
        sh = np.ones(len(q), F)
        for k in range(1, 11):
            h = 0.03 + (rr - 0.1) * (k / 11) ** 1.3
            sh = np.minimum(sh, np.clip(f((q + l_ * h[:, None]).astype(F)) / (0.03 + 0.10 * h) + 0.25, 0, 1))
        glow[near] += power * lit * sh * np.clip(1 - (rr / (reach_ * 1.6)) ** 2, 0, 1) ** 1.6
    return np.stack([t, t, t, np.clip(glow * (0.35 + 0.65 * ss(0.1, 0.8, far)), 0, 1)], 1)


def face_out(v, f, n):
    """Winds the whole mesh so that it faces along n. (Not each triangle for itself: at a sharp edge n is only a guess.)"""
    g = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    return f[:, ::-1] if (g * n[f].mean(1)).sum() < 0 else f


def rock():
    v, f = mesh(air, LOW, HIGH, 0.075 / Q)
    v, f = crumbs(v, f, 2000)
    print('raw', len(f))
    v, f = thin(v, f, int(46000 * min(Q, 1)))
    v, f = pack(v, f[v[f].mean(1)[:, 0] < -16.62])
    n = -grad(air, v.astype(F), 0.028)
    f = face_out(v, f, n)
    col = shade(v, n, 0.62)
    # The grain goes round the way, not along it. Where a triangle lies across the join its corners are parted.
    _, o, run = frame(v.astype(F), True)
    s, lat, up, w, h = o.T
    ang = np.arctan2((up - 0.4 * h) / (0.6 * h), -lat / w)
    uv = np.stack([run / TILE, (ang + np.pi / 2) % (2 * np.pi) / (2 * np.pi) * TURNS], 1)
    c = uv[f]
    # Where the wall turns to face along the way, distance from the middle takes the place of distance gone
    ahead = np.stack([on_way(float(q) % 30, ['main', 'main', 'sleep', 'boots', 'water'][int(q // 30)] if q >= 30 else 'main')[1] for q in s[f[:, 0]]])
    turn = (n[f].mean(1) * ahead).sum(1)
    out_ = np.hypot(lat, up - 0.4 * h)
    c[:, :, 0] += (np.where(np.abs(turn) < 0.45, 0, np.sign(turn))[:, None] * out_[f]) / TILE
    wrap = (c[:, :, 1].max(1) - c[:, :, 1].min(1)) > TURNS / 2
    c[:, :, 1] += (wrap[:, None] & (c[:, :, 1] < TURNS / 2)) * TURNS
    torn = (c[:, :, 0].max(1) - c[:, :, 0].min(1)) > 0.7  # where two ways meet: take the grain of one of them
    c[torn, :, 0] = c[torn, :1, 0]
    flat = np.concatenate([f.reshape(-1, 1), np.round(c.reshape(-1, 2) * 512)], 1).astype(np.int64)
    _, first, to = np.unique(flat, axis=0, return_index=True, return_inverse=True)
    k = f.reshape(-1)[first]
    return 'rock', v[k], to.reshape(-1, 3), col[k], n[k], c.reshape(-1, 2)[first]


def walk():
    solid = lambda p: np.maximum(air(p, True), -np.minimum(np.minimum(collars(p), worms(p)), posts(p)))  # noqa: E731
    v, f = mesh(solid, LOW, HIGH, 0.12)
    v, f = crumbs(v, f, 1500)
    v, f = thin(v, f, 7000)
    v, f = pack(v, f[v[f].mean(1)[:, 0] < -16.62])
    return 'walk', v, face_out(v, f, -grad(solid, v.astype(F))), None, None


def thing(name, dist, lo, hi, voxel, tris, base, own=True, e=0.014, clip=0.12):
    v, f = mesh(dist, lo, hi, voxel)
    v, f = crumbs(v, f, 30)
    if clip is not None:  # what is deep in the rock is never seen
        v, f = pack(v, f[air(v[f].mean(1).astype(F)) < clip])
    v, f = thin(v, f, tris)
    v = v.astype(F)
    n = grad(dist, v, e)
    return name, v, face_out(v, f, n), shade(v, n, base, dist if own else None, 0.05), n


def many(name, things):
    """Puts several meshes into one."""
    vs, fs, cs, ns, k = [], [], [], [], 0
    for _, v, f, c, n in things:
        vs.append(v), fs.append(f + k), cs.append(c), ns.append(n)
        k += len(v)
    return name, np.concatenate(vs), np.concatenate(fs), np.concatenate(cs), np.concatenate(ns)


def faces():
    res = []
    for c, R, k, kind in FACES:
        def dist(p, c=c, R=R, k=k, kind=kind):
            return visage(((p - c) @ R / k).astype(F), kind) * k
        r = 1.35 * k
        res.append(thing('face', dist, c - r, c + r, 0.028 * k, 5200 if k > 0.8 else 1500, 0.80, e=0.02 * k, clip=0.05))
    return many('faces', res)


def hands():
    res = []
    for c, R, k, curl in HANDS:
        def dist(p, c=c, R=R, k=k, curl=curl):
            return hand(((p - c) @ R / k).astype(F), curl) * k
        res.append(thing('hand', dist, c - 0.62 * k, c + 0.62 * k, 0.0085 * k, 1100, 0.86, e=0.006, clip=0.06))
    return many('hands', res)


def pale():
    res = []
    for (d, m, f), n in zip(COLLARS, [4200, 7500, 3600, 4200, 3600]):
        res.append(thing('collar', d, m[:3] - V(1.9, 0.4, 1.9), m[:3] + V(1.9, 3.0, 1.9), 0.034 / Q, n, 0.78))
    return many('pale', res)


# ------------------------------------------------------------------------------- roots and weed

def floor_y(x, z):
    return float(floor_at(V(x, -9.8, z))[0, 1])


def shelf(p):
    """A bed cut out of the rock, worn to the shape of whoever lay in it."""
    y = SHELF_Y
    d = np.maximum(np.abs(p[:, 0] + 26.95) - 0.62, np.maximum(np.abs(p[:, 2] + 2.3) - 1.18, np.abs(p[:, 1] - y - 0.12) - 0.4)) + noise(p, 3, 2) * 0.04
    worn = su(ell(p, (-26.85, y + 0.62, -2.2), (0.27, 0.22, 0.72)), ell(p, (-26.85, y + 0.6, -3.12), (0.16, 0.17, 0.19)), 0.12)
    legs = su(cap(p, (-26.75, y + 0.6, -1.75), (-26.62, y + 0.6, -1.2), 0.13), cap(p, (-26.62, y + 0.6, -1.2), (-26.86, y + 0.62, -0.95 - 0.25), 0.11), 0.08)
    return sd(d, su(worn, legs, 0.1), 0.05)


def boots(p):
    """Eleven pairs, toes to the wall, as they would stand outside a bedroom door."""
    d = np.full(len(p), 9.0, F)
    for i in range(22):
        x, z, y = BOOT[i]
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


def tube(pts, rad, sides, tone):
    """A soft pipe through points. Returns vertices, faces, tones, normals."""
    pts = np.asarray(pts, F)
    t = np.gradient(pts, axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6)
    ref = V(0.31, 0.2, 0.93)
    x = np.cross(t, ref)
    x /= np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-6)
    y = np.cross(t, x)
    a = np.arange(sides) / sides * 2 * np.pi
    n = np.cos(a)[None, :, None] * x[:, None] + np.sin(a)[None, :, None] * y[:, None]
    v = pts[:, None] + n * np.asarray(rad, F)[:, None, None]
    i = np.arange(len(pts) - 1)[:, None] * sides + np.arange(sides)[None]
    j = np.arange(len(pts) - 1)[:, None] * sides + (np.arange(sides)[None] + 1) % sides
    f = np.concatenate([np.stack([i, i + sides, j], -1).reshape(-1, 3), np.stack([j, i + sides, j + sides], -1).reshape(-1, 3)])
    v, n = v.reshape(-1, 3), n.reshape(-1, 3)
    return v, face_out(v, f, n), np.repeat(np.asarray(tone, F), sides), n


def cords():
    """Roots as thick as a wrist. All of them run the same way: in, and to where it sits."""
    r = np.random.default_rng(88)
    parts_ = []
    end = 24.6
    for i, deg in enumerate([172, 158, 20, 8, 128, 40, 100, 148]):
        s0 = [2.2, 3.6, 2.6, 7.5, 6.0, 12.0, 14.2, 16.0][i]
        ss_ = np.arange(s0, end, 0.13)
        c, dirs = [], []
        for s in ss_:
            m, f = on_way(s)
            # turned a little at a time at the corners, or it would jump
            m0, f0 = on_way(max(s - 0.5, 0))
            m1, f1 = on_way(min(s + 0.5, 31))
            f = unit(f0 + f1)
            a = np.radians(deg + 14 * np.sin(s * 0.9 + i * 2) + 7 * np.sin(s * 2.3 + i) + (22 + 9 * i - deg) * float(ss(21.0, 24.4, s)))
            c.append(m[:3] + UP * m[4] * 0.42)
            dirs.append(unit(-left(f) * np.cos(a) + UP * np.sin(a)))
        c, dirs = np.array(c), np.array(dirs)
        both = lambda p: np.maximum(air(p), -collars(p))  # noqa: E731
        t = strike(c, dirs, both)
        t = np.minimum(t, np.convolve(np.pad(t, 2, mode='edge'), np.ones(5) / 5, 'valid') + 0.06)
        k = (ss_ - s0) / (end - s0)
        rad = (0.011 + 0.024 * k) * (1 + 0.22 * np.sin(ss_ * 9 + i) + 0.16 * np.sin(ss_ * 23 + 2 * i))
        pts = c + dirs * (t - rad * 0.55)[:, None]
        # the last of it goes into the wall, on the side where it sits
        pts = pts + dirs * (0.25 * ss(end - 0.7, end, ss_))[:, None]
        parts_.append(tube(pts, rad, 6, np.full(len(pts), 0.62)))
        # and side roots, thin, let down from it
        for _ in range(9):
            j = r.integers(4, len(pts) - 6)
            q, step = [pts[j]], unit(r.normal(size=3) * V(1, 0.3, 1) - UP * 0.7) * 0.07
            for _ in range(5):
                step = unit(step + r.normal(size=3) * 0.03 - UP * 0.02) * 0.08
                q.append(q[-1] + step)
            parts_.append(tube(q, np.linspace(rad[j] * 0.5, 0.004, 6), 3, np.linspace(0.7, 0.4, 6)))
    # the twig that stands in the mouth, and two more after it
    for s, lat, tall in [(13.75, -0.42, 0.62), (16.0, 0.5, 0.4), (27.2, -0.55, 0.5)]:
        m, f = on_way(s)
        g = beside(s, lat) - UP * 0.03
        L = left(f)
        stem = [g, g + UP * 0.10 * tall + L * 0.10, g + UP * 0.30 * tall + L * 0.26, g + UP * 0.55 * tall + L * 0.30, g + UP * 0.72 * tall + L * 0.25]
        parts_.append(tube(stem, [.016, .015, .013, .011, .010], 5, [.9] * 5))
        parts_.append(tube([stem[-1], stem[-1] + UP * 0.16 * tall + L * 0.12, stem[-1] + UP * 0.34 * tall + L * 0.13], [.010, .008, .004], 4, [.9] * 3))
        parts_.append(tube([stem[-1], stem[-1] + UP * 0.12 * tall - L * 0.10, stem[-1] + UP * 0.25 * tall - L * 0.20], [.009, .007, .004], 4, [.9] * 3))
    v, f, t, n = [], [], [], []
    k = 0
    for a, b, c, d in parts_:
        v.append(a), f.append(b + k), t.append(c), n.append(d)
        k += len(a)
    v, f, t, n = map(np.concatenate, (v, f, t, n))
    col = shade(v, n, 0.8)
    col[:, :3] *= t[:, None] * 1.1
    return 'roots', v, f, col, n


def weed():
    """What is underfoot: black weed, matted, combed the way everything down here goes. And hairs let down from the roof."""
    r = np.random.default_rng(5)
    base, kind, along = [], [], []
    for name, length, n in [('main', 31.9, 2400), ('sleep', 7.5, 400), ('boots', 6.0, 330), ('water', 4.0, 160)]:
        for _ in range(n):
            s = r.uniform(1.75 if name == 'main' else 0.4, length - 0.6)
            m, f = on_way(s, name)
            x = r.choice([-1, 1]) * (1 - abs(r.normal(0, 0.5)))
            if name == 'main' and abs(s - 11.1) < 0.5 and r.random() < 0.5:
                continue
            base.append(m[:3] + left(f) * x * m[3] * 0.96 + UP * 0.8)
            along.append(f)
            kind.append(abs(x))
    base, along, kind = np.array(base, F), np.array(along, F), np.array(kind, F)
    thick = noise(base, 0.8, 3) + 0.25 > r.uniform(-0.7, 0.7, len(base))
    base, along, kind = base[thick], along[thick], kind[thick]
    ok = air(base) < 0.05
    base, along, kind = base[ok], along[ok], kind[ok]
    g = floor_at(base)
    v, f, t, nn = [], [], [], []
    k = 0

    def ribbon(pts, width, tones, side):
        nonlocal k
        n_ = len(pts)
        a = np.array([p - side * w for p, w in zip(pts, width)] + [p + side * w for p, w in zip(pts, width)], F)
        i = np.arange(n_ - 1)
        q = np.concatenate([np.stack([i, i + 1, i + n_], 1), np.stack([i + n_, i + 1, i + n_ + 1], 1)])
        v.append(a), f.append(q + k), t.append(np.tile(tones, 2))
        k += len(a)

    for at, fw, x in zip(g, along, kind):
        for _ in range(2):
            tall = r.uniform(0.5, 1.0) * (0.07 + 0.20 * float(ss(0.35, 0.95, x)))
            lie = unit(fw * r.uniform(0.2, 1.0) + r.normal(size=3) * V(0.8, 0, 0.8)) * tall * r.uniform(0.6, 1.5)
            o = at + V(r.uniform(-0.06, 0.06), -0.015, r.uniform(-0.06, 0.06))
            pts = [o, o + UP * tall * 0.62 + lie * 0.25, o + UP * tall * 0.86 + lie * 0.68, o + UP * tall * 0.60 + lie * 1.15]
            side = unit(np.cross(lie, UP))
            w = r.uniform(0.007, 0.014)
            ribbon(pts, [w, w, w * 0.8, w * 0.15], np.array([0.15, 0.45, 0.8, 0.95]) * r.uniform(0.55, 1.1), side)
            nn.append(np.tile(unit(UP + lie * 0.6 / tall), (8, 1)))
    # hairs
    roof, wayd = [], []
    for _ in range(620):
        s = r.uniform(1.8, 29.0)
        if 24.4 < s < 27.4 and r.random() < 0.6:
            continue
        m, f_ = on_way(s)
        a = np.radians(r.normal(90, 34))
        roof.append((m[:3] + UP * m[4] * 0.42, unit(-left(f_) * np.cos(a) + UP * np.sin(a))))
        wayd.append(f_)
    c, dr = np.array([a for a, _ in roof], F), np.array([b for _, b in roof], F)
    top = c + dr * (strike(c, dr) + 0.02)[:, None]
    for at, fw in zip(top, wayd):
        ln = r.uniform(0.10, 0.62) ** 1.3
        sway = r.normal(size=3) * V(1, 0, 1) * 0.10 * ln
        pts = [at, at - UP * ln * 0.35 + sway * 0.6, at - UP * ln * 0.7 + sway * 1.4, at - UP * ln + sway * 1.2]
        ribbon(pts, [0.008, 0.007, 0.006, 0.003], np.array([0.3, 0.5, 0.65, 0.8]), left(fw))
        nn.append(np.tile(unit(-fw + UP * 0.2), (8, 1)))
    v, f, t, n = map(np.concatenate, (v, f, t, nn))
    n = n.astype(F)
    col = shade(v, n, 0.75)
    col[:, :3] = np.clip(col[:, :3], 0.25, 1) * t[:, None]
    return 'weed', v, f, col, n


SHELF_Y = floor_y(-26.3, -2.6) - 0.05
BOOT = []
for _i in range(22):
    _x = -29.95 + 0.255 * (_i // 2) + 0.105 * (_i % 2) + 0.012 * np.sin(_i * 5)
    _z = -30.02 + 0.02 * np.cos(_i * 3)
    BOOT.append((_x, _z, floor_y(_x, _z) + 0.005))

m11 = on_way(12.5)[0]
m24 = on_way(24.6)[0]
MAKE = {
    'rock': rock,
    'walk': walk,
    'pale': pale,
    'faces': faces,
    'hands': hands,
    'worm': lambda: many('worm', [thing('w', worms, m11[:3] - V(2.4, 0.3, 2.4), m11[:3] + V(2.4, 1.3, 2.4), 0.022, 5200, 0.95),
                                  thing('w', worms, m24[:3] - V(1.6, 0.3, 1.6), m24[:3] + V(1.6, 1.0, 1.6), 0.02, 1500, 0.95)]),
    'posts': lambda: many('posts', [thing('p', q, a - V(0.5, 0.2, 0.5), a + V(0.5, 2.3, 0.5), 0.022, 900, 0.95)
                                    for q, a in zip(POSTS, [beside(12.95, 1.0), beside(19.0, -0.74), beside(28.9, 0.86), beside(29.7, 1.02), beside(29.3, -0.9)])]),
    'late': lambda: ('late',) + thing('late', LATE, beside(12.0, -1.2) - V(0.5, 0.2, 0.5), beside(12.0, -1.2) + V(0.5, 2.3, 0.5), 0.022, 900, 0.95)[1:],
    'roots': cords,
    'weed': weed,
    'shelf': lambda: thing('shelf', shelf, (-27.8, -10.8, -3.8), (-26.1, -9.6, -0.9), 0.04, 1500, 0.72),
    'boots': lambda: thing('boots', boots, (-30.3, -11.0, -30.4), (-27.2, -10.2, -29.7), 0.016, 5000, 0.62),
}
if __name__ == '__main__':
    import pickle
    import time
    tmp = os.environ.get('PARTS')  # each part may be made by itself, side by side with the others
    parts = []
    for k, make in MAKE.items():
        if ONLY and k not in ONLY:
            if not tmp or os.environ.get('NOWRITE'):
                continue
            parts.append(pickle.load(open(os.path.join(tmp, k + '.pkl'), 'rb')))
            continue
        t0 = time.time()
        parts.append(make())
        print(k, round(time.time() - t0, 1), 's', len(parts[-1][2]))
        if tmp:
            pickle.dump(parts[-1], open(os.path.join(tmp, k + '.pkl'), 'wb'))
    if not os.environ.get('NOWRITE'):
        # In three stretches, so that what is round the corner need not be drawn
        cut = []
        for name, v, f, *per in parts:
            if name in ('walk', 'late', 'shelf', 'boots') or len(f) < 3000:
                cut.append((name, v, f, *per))
                continue
            s = frame(v[f].mean(1).astype(F))[1][:, 0]
            zone = (s > 14.8).astype(int) + (s > 24.6)
            zone[(s >= 60) & (s < 90)] = 3
            for z in range(4):
                if (zone == z).sum() > 40:
                    kept = pack(v, f[zone == z], *per)
                    cut.append((f'{name}_{z}', *kept))
        write_glb(os.path.join(out, 'below.glb'), cut)
        for k, at in {'SLEEPER_AT': FACES[1][0], 'WORM_AT': m11[:3] + left(on_way(12.5)[1]) * 1.2 + UP * 0.6, 'POST_AT': beside(12.95, 1.0) + UP * 1.4, 'LATE_AT': beside(12.0, -1.2) + UP * 1.3,
                      'MOUTH': on_way(13.35)[0][:3], 'THROAT': on_way(19.8)[0][:3]}.items():
            print(k, at.round(2).tolist())

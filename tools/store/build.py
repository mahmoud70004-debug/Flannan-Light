"""Builds the store under the light, stone by stone, into public/assets/models/store.glb.  python build.py <out dir>

Everything is in the tower's own space, metres, y up (see src/game/storeRoom.ts, which holds the same plan).
Vertex colour: red is how light the thing is, green the daylight nobody brought down here (what a corner keeps
from getting), blue how wet it is. Every stone and board is a piece of its own, set into what is behind it: nothing
lies in the same plane as anything else, so nothing can shiver.
`walk` and `block` are not drawn. `walk` is walls and floor; `block` stands for the furniture, and goes up to the
ceiling, so that nobody climbs on it.
"""
import os
import sys

import numpy as np
import bpy  # noqa: F401  (brings mathutils with it)
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'below'))
from kit import F, V, unit, write_glb  # noqa: E402

out = sys.argv[1]
FY = -3.4
rng = np.random.default_rng(1900)
A, B = {}, []  # what is drawn, by (room, stuff); what is walked against


def rot(axis, deg):
    x, y, z = np.asarray(axis, float) / np.linalg.norm(axis)
    a = np.radians(deg)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(a) * k + (1 - np.cos(a)) * k @ k


def U(a, b):
    return rng.uniform(a, b)


def put(key, v, f, uv, tone, wet=0.0, n=None, want=None):
    """want: which way the faces look, for those that have to be turned."""
    v = np.asarray(v, float)
    f = np.asarray(f, int)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    keep = np.linalg.norm(fn, axis=1) > 1e-9
    f, fn = f[keep], fn[keep]
    if want is not None:
        w = np.asarray(want, float)
        w = np.broadcast_to(w, v.shape)
        bad = (fn * w[f].sum(1)).sum(1) < 0
        f[bad] = f[bad][:, ::-1]
        fn[bad] *= -1
    if n is None:
        n = np.zeros_like(v)
        for k in range(3):
            np.add.at(n, f[:, k], fn)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    c = np.zeros((len(v), 2))
    c[:, 0], c[:, 1] = tone, wet
    A.setdefault(key, []).append((v, f, np.asarray(uv, float), n, c))


def hexa(key, p, tone=0.7, c=0.008, wet=0.0, along=1, uvs=1.0):
    """A block with its arrises taken off. p: 8 corners, 0-3 one end and 4-7 the other, each going round the same way.
    along: the grain runs from the first end to the second."""
    p = np.asarray(p, float)
    mid = p.mean(0)
    quads = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    v, uv, nn, at = [], [], [], {}
    off = rng.uniform(0, 9, 2)
    g = unit(p[4:].mean(0) - p[:4].mean(0))
    for q, idx in enumerate(quads):
        cs = p[list(idx)]
        n = np.cross(cs[1] - cs[0], cs[2] - cs[0]) + np.cross(cs[2] - cs[0], cs[3] - cs[0])
        n = n / max(np.linalg.norm(n), 1e-9)
        if n @ (cs.mean(0) - mid) < 0:
            n = -n
        t = g - n * (g @ n)
        t = unit(t) if np.linalg.norm(t) > 0.3 else unit(cs[1] - cs[0])
        s = np.cross(n, t)
        for k in range(4):
            a, b = cs[(k + 1) % 4] - cs[k], cs[k - 1] - cs[k]
            la, lb = np.linalg.norm(a), np.linalg.norm(b)
            w = cs[k] + a / max(la, 1e-9) * min(c, la * 0.3) + b / max(lb, 1e-9) * min(c, lb * 0.3)
            at[(q, idx[k])] = len(v)
            v.append(w)
            nn.append(n)
            uv.append([w @ s * uvs + off[0], w @ t * uvs + off[1] + q * 0.37])
    f = []
    for q, idx in enumerate(quads):
        a = [at[(q, i)] for i in idx]
        f += [(a[0], a[1], a[2]), (a[0], a[2], a[3])]
    for q in range(6):
        for r in range(q + 1, 6):
            sh = [i for i in quads[q] if i in quads[r]]
            if len(sh) == 2:
                a, b = sh
                f += [(at[(q, a)], at[(q, b)], at[(r, b)]), (at[(q, a)], at[(r, b)], at[(r, a)])]
    for i in range(8):
        qs = [q for q in range(6) if i in quads[q]]
        f.append(tuple(at[(q, i)] for q in qs))
    v, nn = np.array(v), np.array(nn)
    f = np.array(f)
    fc = v[f].mean(1) - mid
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    bad = (fn * fc).sum(1) < 0
    f[bad] = f[bad][:, ::-1]
    put(key, v, f, uv, tone, wet, nn)


def block(key, c, h, tone=0.7, R=None, ch=0.008, wet=0.0, along='x', skew=0.0):
    """A box by its middle and half its size; the grain runs along one axis."""
    a = 'xyz'.index(along)
    o = [i for i in range(3) if i != a]
    p = []
    for e in (-1, 1):
        for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = np.zeros(3)
            q[a], q[o[0]], q[o[1]] = e * h[a], s * h[o[0]], t * h[o[1]]
            p.append(q + rng.normal(0, skew, 3) if skew else q)
    p = np.array(p)
    if R is not None:
        p = p @ np.asarray(R).T
    hexa(key, p + np.asarray(c, float), tone, ch, wet)


def beam(key, a, b, w, h, tone=0.6, ch=0.012, up=(0, 1, 0), wet=0.0):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = unit(b - a)
    s = unit(np.cross(np.asarray(up, float), d))
    u = np.cross(d, s)
    r = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    hexa(key, [e + s * i * w / 2 + u * j * h / 2 for e in (a, b) for i, j in r], tone, ch, wet)


def lathe(key, prof, at, tone=0.6, seg=16, R=None, wet=0.0, groove=0.0, caps=True, uvs=1.0):
    """prof: (radius, height) going up. groove: how far the joints between staves go in."""
    prof = np.asarray(prof, float)
    v, uv, tn = [], [], []
    off = rng.uniform(0, 9, 2)
    ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    shade = rng.uniform(-0.09, 0.09, seg)
    for i, (r, h) in enumerate(prof):
        for k in range(seg + 1):
            a = 2 * np.pi * k / seg
            g = r - (groove if groove and k % 2 else 0)
            v.append([g * np.sin(a), h, g * np.cos(a)])
            uv.append([k / seg * 2 * np.pi * prof[:, 0].max() * uvs + off[0], ln[i] * uvs + off[1]])
            tn.append(tone + (shade[(k // 2) % seg] if groove else 0))
    f = []
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * (seg + 1) + k, (i + 1) * (seg + 1) + k
            f += [(a, a + 1, b + 1), (a, b + 1, b)]
    v = np.array(v)
    want = v * [1, 0, 1]
    d = np.gradient(prof, axis=0)
    nr, nh = d[:, 1], -d[:, 0]
    k = np.maximum(np.hypot(nr, nh), 1e-9)
    dirs = unit_rows(want)
    n = dirs * np.repeat(nr / k, seg + 1)[:, None]
    n[:, 1] = np.repeat(nh / k, seg + 1)
    f = np.array(f)
    if caps:
        for i, s in ((0, -1), (len(prof) - 1, 1)):
            if prof[i, 0] < 1e-3:
                continue
            m = len(v)
            ring = v[i * (seg + 1):(i + 1) * (seg + 1)]
            v = np.concatenate([v, ring, [[0, prof[i, 1], 0]]])
            n = np.concatenate([n, np.tile([0, s, 0], (seg + 2, 1))])
            uv += [[p[0] * uvs + off[1], p[2] * uvs + off[0]] for p in ring] + [[off[1], off[0]]]
            tn += [tone * 0.92] * (seg + 2)
            f = np.concatenate([f, [(m + k, m + k + 1, m + seg + 1) for k in range(seg)]])
    if R is not None:
        v, n = v @ np.asarray(R).T, n @ np.asarray(R).T
    put(key, v + np.asarray(at, float), f, uv, np.array(tn), wet, n, n)


def unit_rows(a):
    return a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9)


def tube(key, pts, r, tone=0.5, seg=7, wet=0.0, close=False, uvs=1.0):
    pts = np.asarray(pts, float)
    n = len(pts)
    d = np.gradient(pts, axis=0) if not close else np.roll(pts, -1, 0) - np.roll(pts, 1, 0)
    d = unit_rows(d)
    up = V(0.13, 0.98, 0.21) if abs(d[0] @ V(0, 1, 0)) < 0.9 else V(1, 0, 0)
    v, nn, uv = [], [], []
    ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    rr = np.broadcast_to(r, (n,))
    s = unit(np.cross(up, d[0]))
    for i in range(n):
        s = unit(s - d[i] * (s @ d[i]))
        u = np.cross(d[i], s)
        for k in range(seg + 1):
            a = 2 * np.pi * k / seg
            w = s * np.cos(a) + u * np.sin(a)
            v.append(pts[i] + w * rr[i])
            nn.append(w)
            uv.append([k / seg * 6.3 * rr.max() * uvs, ln[i] * uvs])
    f = []
    for i in range(n if close else n - 1):
        j = (i + 1) % n
        for k in range(seg):
            a, b = i * (seg + 1) + k, j * (seg + 1) + k
            f += [(a, a + 1, b + 1), (a, b + 1, b)]
    put(key, v, f, uv, tone, wet, np.array(nn), np.array(nn))


# ------------------------------------------------------------------ masonry

def lay(key, P, length, high, holes, row=(0.2, 0.31), wide=(0.26, 0.6), proud=0.03, tone=0.72, clip=None, wet=None,
        joint=0.009, back=True, uv=0.9):
    """Courses of stones on a surface. P(t, h) gives points and the way they face. holes(h0, h1) -> [(t0, t1)] kept free;
    clip(h0) -> (t0, t1) the ends of this course."""
    hs = [0.0]
    while hs[-1] < high - row[0] * 0.6:
        hs.append(hs[-1] + U(*row))
    hs = np.array(hs) * high / hs[-1]
    for h0, h1 in zip(hs, hs[1:]):
        lo, hi = clip(h0, h1) if clip else (0.0, length)
        if hi - lo < 0.08:
            continue
        runs, at = [], lo
        for a, b in sorted(holes(h0, h1)):
            if a > at:
                runs.append((at, min(a, hi)))
            at = max(at, b)
        if at < hi:
            runs.append((at, hi))
        for a, b in runs:
            if b - a < 0.05:
                continue
            if back:
                n = max(1, int((b - a) / 0.5))
                t = np.linspace(a, b, n + 1)
                p0, m0 = P(t, np.full(n + 1, h0))
                p1, m1 = P(t, np.full(n + 1, h1))
                v = np.concatenate([p0, p1])
                m = np.concatenate([m0, m1])
                f = [q for k in range(n) for q in ((k, k + 1, k + n + 2), (k, k + n + 2, k + n + 1))]
                put(key, v, f, np.stack([np.tile(t, 2), np.repeat([h0, h1], n + 1)], 1) * 1.7, 0.36, 0.1, m, m)
            ts = [a]
            while ts[-1] < b - wide[0] * 0.5:
                ts.append(ts[-1] + U(*wide))
            ts = np.array(ts)
            ts = a + (ts - a) * (b - a) / (ts[-1] - a) if len(ts) > 1 else np.array([a, b])
            for t0, t1 in zip(ts, ts[1:]):
                e = min(0.022, (t1 - t0) * 0.25)
                g = min(0.022, (h1 - h0) * 0.25)
                u = np.array([t0 + joint, t0 + joint + e, (t0 + t1) / 2, t1 - joint - e, t1 - joint])
                w = np.array([h0 + joint, h0 + joint + g, h1 - joint - g, h1 - joint])
                T, H = np.meshgrid(u, w)
                T = T + rng.normal(0, 0.006, T.shape) * (np.abs(T - T.mean()) < (t1 - t0) * 0.45)
                H = H + rng.normal(0, 0.005, H.shape)
                p, m = P(T.ravel(), H.ravel())
                inner = np.zeros(T.shape, bool)
                inner[1:-1, 1:-1] = True
                lift = np.where(inner, U(0.35, 1.0) * proud + rng.normal(0, proud * 0.16, T.shape), -0.02)
                v = p + m * lift.ravel()[:, None]
                c = T.shape[1]
                f = []
                for i in range(3):
                    for j in range(4):
                        k = i * c + j
                        f += [(k, k + 1, k + c + 1), (k, k + c + 1, k + c)]
                o = rng.uniform(0, 7, 2)
                fl = rng.choice([-1, 1], 2)
                tn = np.clip(tone + rng.normal(0, 0.085), 0.3, 1.0)
                we = wet(p) if wet else 0.0
                put(key, v, f, np.stack([T.ravel() * fl[0] + o[0], H.ravel() * fl[1] + o[1]], 1) * uv, tn, we, None, m)


def flat(origin, along, normal):
    o, a, n = map(lambda q: np.asarray(q, float), (origin, along, normal))
    return lambda t, h: (o + np.outer(t, a) + np.outer(h, [0, 1, 0]), np.tile(n, (len(t), 1)))


class Vault:
    """A barrel along x: two walls and what springs between them, unrolled from the foot of the south wall to the foot
    of the north one."""

    def __init__(self, x0, x1, zs, zn, spring, rise, low=0.0):
        self.x0, self.x1, self.zs, self.zn, self.spring, self.rise, self.low = x0, x1, zs, zn, spring, rise, low
        w = (zs - zn) / 2
        a = np.linspace(0, np.pi, 80)
        arc = np.stack([(zs + zn) / 2 + w * np.cos(a), FY + spring + rise * np.sin(a)], 1)
        self.p = np.concatenate([[[zs, FY - low]], arc, [[zn, FY - low]]])
        self.s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.p, axis=0), axis=1))])
        self.high = self.s[-1]

    def __call__(self, t, h):
        z = np.interp(h, self.s, self.p[:, 0])
        y = np.interp(h, self.s, self.p[:, 1])
        e = 0.05
        dz = np.interp(h + e, self.s, self.p[:, 0]) - np.interp(h - e, self.s, self.p[:, 0])
        dy = np.interp(h + e, self.s, self.p[:, 1]) - np.interp(h - e, self.s, self.p[:, 1])
        n = unit_rows(np.stack([0 * t, dz, -dy], 1))
        return np.stack([self.x0 + t, y, z], 1), n

    def span(self, y):
        """How wide the end wall is at this height above the floor."""
        if y <= self.spring:
            return self.zn, self.zs
        k = np.sqrt(max(0.0, 1 - ((y - self.spring) / self.rise) ** 2))
        m, w = (self.zs + self.zn) / 2, (self.zs - self.zn) / 2
        return m - w * k, m + w * k

    def end(self, key, x, face, holes, low=0.0, **k):
        """The wall across one end of it."""
        P = flat((x, FY - low, 0), (0, 0, 1), (face, 0, 0))
        lay(key, P, 0, self.spring + self.rise + low, lambda a, b: holes(a - low, b - low),
            clip=lambda a, b: self.span(max(0, a - low)), **k)


def arch(half, spring, r=None, n=9):
    """An opening from its right foot over the top to its left one: (sideways, up)."""
    r = r or half
    apex = np.arccos((r - half) / r)
    a = np.linspace(0, apex, n)
    right = np.stack([half - r + r * np.cos(a), spring + r * np.sin(a)], 1)
    return np.concatenate([[[half, 0]], right, (right * [-1, 1])[:-1][::-1], [[-half, 0]]])


def gap(mid, path, more=0.12):
    """What an arch takes out of a course. The ring of dressed stone covers the steps."""
    y = path[:, 1]
    top = y.max()

    def f(h0, h1):
        if h0 > top + more:
            return []
        k = int(np.argmax(y))
        x = np.interp(max(h0, 0), y[:k + 1], path[:k + 1, 0]) if h0 < top else 0
        return [(mid - x - more, mid + x + more)]
    return f


def ring(key, path, to3, thick, wide=0.2, each=0.24, tone=0.8, proud=0.035, wet=0.0):
    """Dressed stones round an opening, right through the wall. to3(side, up, through) -> point."""
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    n = max(3, int(round(s[-1] / each)))
    cut = np.linspace(0, s[-1], n + 1)
    at = lambda q: np.array([np.interp(q, s, path[:, 0]), np.interp(q, s, path[:, 1])])

    def out_(q):
        d = at(min(q + 0.03, s[-1])) - at(max(q - 0.03, 0))
        return unit(np.array([d[1], -d[0]]))
    for a, b in zip(cut, cut[1:]):
        a, b = a + 0.004, b - 0.004
        w = wide * U(0.85, 1.2)
        q = []
        for e in (-1, 1):
            z = e * (thick / 2 + proud * U(0.6, 1.1))
            for k, far in ((a, 0), (b, 0), (b, w), (a, w)):
                p = at(k) + out_(k) * far
                q.append(to3(p[0], p[1], z))
        hexa(key, q, np.clip(tone + rng.normal(0, 0.07), 0.4, 1), 0.012, wet, uvs=0.9)


def plate(to3, u0, u1, v0, v1, hole=None):
    """Mortar in the thick of a wall, so that no joint goes right through it. hole: (sideways, up) along its top edge
    from left to right, and how low it goes."""
    q = [(u0, u1, v0, v1, v1)]
    if hole is not None:
        top, low = hole
        q = [(u0, top[0][0], v0, v1, v1), (top[-1][0], u1, v0, v1, v1)]
        q += [(a[0], b[0], (a[1], b[1]), v1, v1) for a, b in zip(top, top[1:]) if b[0] - a[0] > 1e-6]
        if low > v0:
            q.append((top[0][0], top[-1][0], v0, low, low))
    w = np.cross(np.asarray(to3(1, 0)) - to3(0, 0), np.asarray(to3(0, 1)) - to3(0, 0))
    for a, b, lo, hi, _ in q:
        la, lb = lo if isinstance(lo, tuple) else (lo, lo)
        v = np.array([to3(a, la), to3(b, lb), to3(b, hi), to3(a, hi)], float)
        for e in (-1, 1):
            put(('shell', 'stone'), v, [(0, 1, 2), (0, 2, 3)], [(a, la), (b, lb), (b, hi), (a, hi)], 0.3, 0.1, None, w * e)


def over(mid, path, more=0.06):
    p = path[1:-1][::-1]
    c = np.array([0, path[1, 1]])
    d = p - c
    p = c + d * (1 + more / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6))
    return [(mid + x, y) for x, y in p], -1


def square(z0, z1, y0, y1, more=0.04):
    return [(z0 - more, y1 + more), (z1 + more, y1 + more)], y0 - more


def grille(room, x, z0, z1, y0, y1, thick):
    """A barred opening in a wall across x."""
    k = (room, 'stone')
    m = (z0 + z1) / 2
    t = thick / 2 + 0.03
    n = 3
    for i in range(n):
        a, b = z0 - 0.2 + (z1 - z0 + 0.4) * i / n, z0 - 0.2 + (z1 - z0 + 0.4) * (i + 1) / n
        block(k, (x, FY + y0 - 0.075, (a + b) / 2), (t + 0.03, 0.073, (b - a) / 2 - 0.004), 0.82 + U(-.06, .06), along='z', ch=0.014)
        block(k, (x, FY + y1 + 0.10, (a + b) / 2), (t, 0.098, (b - a) / 2 - 0.004), 0.8 + U(-.06, .06), along='z', ch=0.014)
        c, d = y0 + (y1 - y0) * i / n, y0 + (y1 - y0) * (i + 1) / n
        for e, z in ((-1, z0), (1, z1)):
            w = U(0.09, 0.13)
            block(k, (x, FY + (c + d) / 2, z + e * w), (t, (d - c) / 2 - 0.004, w), 0.8 + U(-.07, .07), along='y', ch=0.014)
    z = np.ceil((z0 + 0.03) / 0.13) * 0.13
    i = (room, 'iron')
    while z < z1 - 0.02:  # on the same beat as the shadows that cellarMaterial.ts gives them
        tube(i, [(x, FY + y0 - 0.02, z), (x, FY + y1 + 0.02, z)], 0.014, 0.42, 7)
        z += 0.13
    for h in (0.24, 0.76):
        block(i, (x, FY + y0 + (y1 - y0) * h, m), (0.021, 0.018, (z1 - z0) / 2 + 0.03), 0.4, along='z', ch=0.004)


def slot(z0, z1, y0, y1, more=0.12):
    return lambda a, b: [(z0 - more, z1 + more)] if b > y0 - 0.1 and a < y1 + 0.13 else []


def both(*fs):
    return lambda a, b: [q for f in fs for q in f(a, b)]


def flags(room, x0, x1, z0, z1, size=(0.42, 0.72), tone=0.62, wet=0.12, y=FY):
    P = lambda t, h: (np.stack([x0 + t, np.full(len(t), y - 0.011), z0 + h], 1), np.tile([0.0, 1, 0], (len(t), 1)))
    lay((room, 'stone'), P, x1 - x0, z1 - z0, lambda a, b: [], row=size, wide=(size[0], size[1] * 1.4), proud=0.011, tone=tone,
        wet=lambda p: wet, joint=0.007, uv=0.8)


def solid(kind, c, h):
    B.append((kind, np.asarray(c, float), np.asarray(h, float)))


def wall(x0, x1, z0, z1, y0=-0.2, y1=3.0):
    solid('walk', ((x0 + x1) / 2, FY + (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0) / 2, (y1 - y0) / 2, abs(z1 - z0) / 2))


def stand(x, z, hx, hz, top=2.6):
    solid('block', (x, FY + top / 2, z), (hx, top / 2, hz))


# ---- the plan: receiving room, gallery of the tanks, back vault, and the cistern in the middle of them that nobody
#      can get into and everybody has to look at
G = Vault(-0.95, 6.0, -9.05, -11.25, 1.5, 0.72)
K = Vault(-4.7, -1.35, -5.8, -10.6, 1.6, 1.12)
C = Vault(-0.95, 2.3, -5.6, -8.75, 1.5, 0.85, low=1.2)
DOOR = arch(0.5, 1.36)
IN_G = 3.4      # the way from the receiving room to the gallery (x)
IN_K = -9.7     # and from the gallery to the vault (z)
OLD = -7.83     # the door that was walled up (z)
OLDPATH = arch(0.5, 1.45, 0.9)

damp = lambda p: np.clip(0.9 - (p[:, 1] - FY) * 0.9, 0.12, 0.9)
none = lambda a, b: []

# receiving room: the walls are flat, the ceiling is timber
R = 'front'
lay((R, 'stone'), flat((2.7, FY, 0), (0, 0, 1), (1, 0, 0)), 0, 2.62, slot(-7.9, -6.7, 0.95, 1.95), clip=lambda a, b: (-8.75, -5.5))
lay((R, 'stone'), flat((6.0, FY, 0), (0, 0, 1), (-1, 0, 0)), 0, 2.62, none, clip=lambda a, b: (-8.75, -5.5))
lay((R, 'stone'), flat((0, FY, -8.75), (1, 0, 0), (0, 0, 1)), 0, 2.62, gap(IN_G, DOOR), clip=lambda a, b: (2.7, 6.0))
lay((R, 'stone'), flat((0, FY, -5.5), (1, 0, 0), (0, 0, -1)), 0, 2.62, lambda a, b: [(3.62, 4.98)] if a < 2.16 else [], clip=lambda a, b: (2.7, 6.0))
ring((R, 'stone'), DOOR, lambda s, u, t: (IN_G + s, FY + u, -8.9 + t * (1.9 if t < 0 else 1)), 0.3)
grille(R, 2.5, -7.9, -6.7, 0.95, 1.95, 0.4)
for e, x in ((-1, 3.745), (1, 4.855)):
    for i in range(6):
        w = U(0.13, 0.2)
        block((R, 'stone'), (x + e * w / 2, FY + 0.175 + i * 0.351, -5.435), (w / 2, 0.171, 0.098), 0.8 + U(-.07, .07), along='y', ch=0.012)
for i in range(3):
    block((R, 'stone'), (3.86 + i * 0.44, FY + 2.215, -5.435), (0.216, 0.105, 0.1), 0.8 + U(-.07, .07), along='x', ch=0.014)
# boards underfoot, with the dark between them
put((R, 'wood'), [(2.6, FY - 0.045, -8.8), (6.1, FY - 0.045, -8.8), (6.1, FY - 0.045, -5.36), (2.6, FY - 0.045, -5.36)], [(0, 1, 2), (0, 2, 3)],
    np.zeros((4, 2)), 0.12, 0, None, (0, 1, 0))
z = -8.76
while z < -5.42:
    w = min(U(0.15, 0.21), -5.36 - z)
    x = 2.66
    while x < 6.04:
        e = min(x + U(1.1, 2.4), 6.04)
        if 6.04 - e < 0.4:
            e = 6.04
        beam((R, 'wood'), (x + 0.003, FY - 0.016 - U(0, 0.003), z + w / 2), (e - 0.003, FY - 0.016 - U(0, 0.003), z + w / 2), w - 0.007, 0.03, U(0.46, 0.66), 0.005)
        x = e
    z += w
block((R, 'wood'), (4.3, FY + 0.004, -5.295), (0.6, 0.014, 0.125), 0.55, along='x', ch=0.006)
# and overhead
for x in np.arange(2.72, 6.0, 0.235):
    beam((R, 'wood'), (x + 0.115, FY + 2.6 + U(0, 0.01), -8.75), (x + 0.115, FY + 2.6 + U(0, 0.01), -5.48), 0.225, 0.03, U(0.36, 0.52), 0.006)
for z in (-6.15, -7.15, -8.15):
    beam((R, 'wood'), (2.66, FY + 2.47, z), (6.04, FY + 2.47 + U(-.01, .01), z), 0.17, 0.22, 0.44, 0.02)
    for x, s in ((2.76, 1), (5.94, -1)):
        block((R, 'stone'), (x, FY + 2.27, z), (0.13, 0.085, 0.13), 0.78, along='x', ch=0.02)

# gallery
R = 'gallery'
lay((R, 'stone'), G, 6.95, G.high, lambda a, b: gap(IN_G - G.x0, DOOR)(a, b) if b < 2.4 else [], wet=damp)
G.end((R, 'stone'), -0.95, 1, gap(IN_K, DOOR), wet=damp)
G.end((R, 'stone'), 6.0, -1, none, wet=damp)
flags(R, -1.5, 6.05, -11.3, -8.75)
for x, lean in ((0.22, 0.03), (2.28, -0.035)):
    zz = -9.19
    beam((R, 'wood'), (x + lean, FY - 0.02, zz), (x, FY + 1.98, zz), 0.15, 0.15, 0.5, 0.018, up=(1, 0, 0))
    beam((R, 'wood'), (x, FY + 2.0, -9.02), (x - lean, FY + 2.02, -11.3), 0.17, 0.14, 0.46, 0.02)
    stand(x, zz, 0.09, 0.1)
TANKS = [-0.42, 0.66, 1.74, 4.72, 5.6]
for i, x in enumerate(TANKS):
    r = 0.42
    at = (x, FY + 0.17, -10.74)
    lathe((R, 'iron'), [(r - .02, 0), (r, 0.02), (r, 0.34), (r + .008, 0.36), (r + .008, 0.41), (r, 0.43), (r, 0.86), (r + .008, 0.88), (r + .008, 0.93), (r, 0.95), (r, 1.3), (r - .03, 1.33),
                        (0.13, 1.47), (0.13, 1.53), (0.1, 1.55)], at, 0.5 + U(-.08, .08), 22, wet=0.35, uvs=0.7)
    for h in (0.385, 0.905):
        for k in range(20):
            a = 2 * np.pi * k / 20
            if np.cos(a) > -0.3:
                block((R, 'iron'), (x + np.sin(a) * (r + .012), at[1] + h, at[2] + np.cos(a) * (r + .012)), (0.009, 0.009, 0.009), 0.62, rot([0, 1, 0], np.degrees(a)), 0.004)
    tube((R, 'iron'), [(x, at[1] + 0.14, at[2] + r - .02), (x, at[1] + 0.14, at[2] + r + .09), (x, at[1] + 0.09, at[2] + r + .115)], 0.018, 0.75, 7)
    tube((R, 'iron'), [(x - .04, at[1] + 0.175, at[2] + r + .06), (x + .04, at[1] + 0.175, at[2] + r + .06)], 0.008, 0.75, 6)
    for dx in (-0.27, 0.27):
        block((R, 'wood'), (x + dx, FY + 0.085, -10.74), (0.06, 0.082, 0.44), 0.4, along='z', ch=0.012)
    stand(x, -10.74, 0.42, 0.42)
stand(3.24, -11.05, 1.1, 0.12)
# where the sixth one stood: the ring it left, and a stool with its face to the wall
for k in range(26):
    a = 2 * np.pi * k / 26 + U(-.05, .05)
    block((R, 'iron'), (3.4 + np.sin(a) * 0.4, FY - 0.001, -10.74 + np.cos(a) * 0.4), (0.035 * U(.6, 1.2), 0.004, 0.012), 0.2, rot([0, 1, 0], np.degrees(a)), 0.002)
block((R, 'wood'), (3.42, FY + 0.43, -10.72), (0.19, 0.022, 0.13), 0.7, rot([0, 1, 0], 6), 0.01)
for sx in (-1, 1):
    for sz in (-1, 1):
        beam((R, 'wood'), (3.42 + sx * 0.2, FY - 0.004, -10.72 + sz * 0.13), (3.42 + sx * 0.14, FY + 0.42, -10.72 + sz * 0.08), 0.035, 0.035, 0.6, 0.006, up=(1, 0, 0))
stand(3.42, -10.72, 0.22, 0.16)
# the end that goes nowhere: rope, two sweeps against the wall
for i in range(6):
    for j in range(2):
        rr = 0.27 - j * 0.06 + U(-.012, .012)
        a = np.linspace(0, 2 * np.pi, 25)[:-1]
        tube((R, 'cloth'), np.stack([5.55 + rr * np.cos(a), FY + 0.03 + i * 0.046 + 0.008 * np.sin(a * 2 + i), -9.42 + rr * np.sin(a)], 1), 0.025, 0.6, 6, close=True, uvs=2)
stand(5.55, -9.42, 0.3, 0.3)
for x, z in ((5.9, -9.95), (5.92, -10.1)):
    tube((R, 'wood'), [(x - 0.4, FY, z), (x - 0.16, FY + 1.0, z), (x - .02, FY + 1.75, z)], 0.024, 0.66, 8)
    block((R, 'wood'), (x - 0.35, FY + 0.28, z), (0.012, 0.3, 0.06), 0.62, rot([0, 0, 1], -13), 0.008, along='y')

# cistern: four walls going down into the water, and steps that go down with them
R = 'cistern'
lay((R, 'stone'), C, 3.25, C.high, none, wet=lambda p: np.clip(1.1 - (p[:, 1] - FY) * 0.7, 0.3, 1))
C.end((R, 'stone'), -0.95, 1, slot(-8.25, -7.0, 0.95, 1.95), low=1.2, wet=damp)
C.end((R, 'stone'), 2.3, -1, slot(-7.9, -6.7, 0.95, 1.95), low=1.2, wet=damp)
for i in range(6):
    block((R, 'stone'), (-0.75 + i * 0.27, FY + 0.32 - i * 0.2 - 0.5, -6.2), (0.133, 0.5, 0.5), 0.66 + U(-.05, .05), along='z', ch=0.018, wet=0.8)
for zz in (-5.72, -6.68):
    tube((R, 'iron'), [(-0.8, FY + 1.1, zz), (0.75, FY - 0.1, zz)], 0.017, 0.4, 6)
    for i in (0, 2, 4):
        tube((R, 'iron'), [(-0.75 + i * 0.27, FY + 0.3 - i * 0.2, zz), (-0.75 + i * 0.27, FY + 1.06 - i * 0.209, zz)], 0.013, 0.4, 6)
tube((R, 'iron'), [(1.5, FY + 2.3, -7.2), (1.5, FY + 1.0, -7.2), (1.5, FY - 0.6, -7.2)], 0.035, 0.42, 8, wet=0.6)

# back vault
R = 'vault'
lay((R, 'stone'), K, 3.35, K.high, none, wet=damp)
K.end((R, 'stone'), -1.35, -1, both(gap(IN_K, DOOR), slot(-8.25, -7.0, 0.95, 1.95)), wet=damp)
old = lambda a, b: [(OLD - 0.72, OLD + 0.72)] if a < 2.42 else []
K.end((R, 'stone'), -4.7, 1, old, wet=damp)
ring((R, 'stone'), DOOR, lambda s, u, t: (-1.15 + t, FY + u, IN_K + s), 0.4, wet=0.3)
grille(R, -1.15, -8.25, -7.0, 0.95, 1.95, 0.4)
flags(R, -4.72, -1.3, -10.65, -5.75, wet=0.3)
# the old door's own frame: finer work than anything else down here
ring((R, 'stone'), OLDPATH, lambda s, u, t: (-4.907 + t, FY + u, OLD + s), 0.4, wide=0.3, each=0.29, tone=0.9, proud=0.0, wet=0.4)
for zz in (OLD - 0.62, OLD + 0.62):
    block((R, 'stone'), (-4.9, FY + 2.2, zz), (0.16, 0.36, 0.2), 0.7, along='y', ch=0.01)
for i in range(4):
    block((R, 'stone'), (-4.9, FY + 2.47, OLD - 0.54 + i * 0.36), (0.165, 0.1, 0.176), 0.72, along='z', ch=0.01)
# a rail for hooks
tube((R, 'iron'), [(-3.0, FY + 2.42, -10.3), (-3.0, FY + 2.42, -8.05)], 0.022, 0.4, 7)
for zz in (-10.05, -8.3):
    tube((R, 'iron'), [(-3.0, FY + 2.42, zz), (-3.0, FY + 2.74, zz)], 0.014, 0.4, 6)
# coal in the corner, behind boards
for i in range(4):
    beam((R, 'wood'), (-4.68, FY + 0.12 + i * 0.185, -9.55), (-3.55, FY + 0.12 + i * 0.185, -9.55), 0.04, 0.172, U(0.34, 0.46), 0.007)
    beam((R, 'wood'), (-3.55, FY + 0.12 + i * 0.185, -10.6), (-3.55, FY + 0.12 + i * 0.185, -9.53), 0.04, 0.172, U(0.34, 0.46), 0.007)
block((R, 'wood'), (-3.55, FY + 0.42, -9.55), (0.05, 0.42, 0.05), 0.4, along='y', ch=0.01)
for i in range(210):
    x, zz = U(-4.66, -3.63), U(-10.55, -9.62)
    d = min(1, max(0, (-3.5 - x) * 0.55 + (-9.5 - zz) * 0.45))
    s = U(0.035, 0.085)
    block((R, 'iron'), (x, FY + 0.30 + 0.42 * d + U(-.03, .03), zz), (s, s * U(.6, 1), s * U(.6, 1)), U(0.10, 0.22), rot(unit(rng.normal(size=3)), U(0, 180)), s * 0.3, wet=0.5, skew=0.01)
put((R, 'iron'), [(-4.7, FY + 0.72, -10.6), (-3.56, FY + 0.44, -10.6), (-3.56, FY + 0.26, -9.56), (-4.7, FY + 0.5, -9.56)], [(0, 1, 2), (0, 2, 3)], np.random.rand(4, 2), 0.06, 0, None, (0, 1, 0))
stand(-4.12, -10.08, 0.6, 0.56)
beam((R, 'wood'), (-3.95, FY + 0.6, -9.9), (-4.35, FY + 1.5, -10.35), 0.032, 0.032, 0.7, 0.008)


def crate(key, c, h, yaw, tone):
    """Boards on battens, not a box with a picture of boards on it."""
    M = rot([0, 1, 0], yaw)
    c = np.asarray(c, float)
    at = lambda q: c + M @ np.asarray(q, float)
    n = max(3, int(round(2 * h[1] / 0.15)))
    w = 2 * h[1] / n
    block((key, 'wood'), c, (h[0] - .02, h[1] - .012, h[2] - .02), 0.1, M, 0.003)
    for i in range(n):
        y = -h[1] + (i + .5) * w
        t = lambda: tone + U(-.09, .09)
        for s in (-1, 1):
            block((key, 'wood'), at((0, y, s * h[2])), (h[0], w / 2 - .003, .011), t(), M, 0.004)
            block((key, 'wood'), at((s * h[0], y, 0)), (.011, w / 2 - .003, h[2] - .012), t(), M, 0.004, along='z')
    m = max(3, int(round(2 * h[2] / 0.16)))
    for i in range(m):
        block((key, 'wood'), at((0, h[1] + .004, -h[2] + (i + .5) * 2 * h[2] / m)), (h[0] + .012, .011, h[2] / m - .003), tone + U(-.09, .09), M, 0.004)
    for s in (-1, 1):
        for e in (-1, 1):
            block((key, 'wood'), at((s * (h[0] - .05), 0, e * (h[2] + .022))), (.04, h[1], .012), tone + .05, M, 0.004, along='y')
            for y in (-.7, 0, .7):
                block((key, 'iron'), at((s * (h[0] - .05), y * h[1], e * (h[2] + .035))), (.006, .006, .004), .5, M, 0.002)


crate(R, (-4.2, FY + 0.33, -6.28), (0.40, 0.31, 0.36), 4, 0.5)
crate(R, (-4.27, FY + 0.88, -6.24), (0.29, 0.21, 0.27), -9, 0.62)
stand(-4.22, -6.28, 0.47, 0.42)
stand(-4.27, -6.24, 0.32, 0.3)


def shelf(room, x0, x1, z, deep, hs, front, tone=0.5):
    """Uprights and boards along x. front: +1 looks toward +z."""
    k = (room, 'wood')
    top = FY + hs[-1] + 0.36
    n = max(1, int(round((x1 - x0) / 0.95)))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        for e in (-1, 1):
            block(k, (x, (FY + top) / 2 - 0.005, z + e * (deep / 2 - .03)), (.024, (top - FY) / 2, .028), tone - .06, along='y', ch=0.007)
    for h in hs:
        for j in range(2):
            beam(k, (x0 - .03, FY + h, z - deep / 4 + j * deep / 2), (x1 + .03, FY + h + U(-.008, .008), z - deep / 4 + j * deep / 2), deep / 2 - .006, .026, tone + U(-.06, .1), 0.006)
    return [FY + h + 0.013 for h in hs]


def jar(room, at, r, h, tone=0.42):
    lathe((room, 'iron'), [(r * .9, 0), (r, .012), (r, h * .68), (r * .62, h * .84), (r * .62, h), (r * .7, h + .004), (r * .7, h + .022)], at, tone, 11, wet=.9, uvs=1.5)


def tin(room, at, r, h, tone):
    lathe((room, 'iron'), [(r, 0), (r, h * .9), (r * .96, h * .93), (r * .96, h)], at, tone, 11, wet=.3, uvs=1.5)


for y in shelf(R, -3.25, -1.75, -10.36, 0.36, (0.42, 0.95, 1.42), 1):
    x = -3.12
    while x < -1.86:
        r = U(.05, .085)
        kind = rng.random()
        zz = -10.36 + U(-.05, .06)
        if kind < .42:
            jar(R, (x, y, zz), r, U(.16, .26), U(.3, .5))
        elif kind < .7:
            tin(R, (x, y, zz), r, U(.1, .19), U(.35, .6))
        elif kind < .85:
            block((R, 'wood'), (x + .02, y + .075, zz), (.085, .073, .1), .55, rot([0, 1, 0], U(-14, 14)), .006)
            x += .07
        x += r * 2 + U(.02, .1)
stand(-2.5, -10.36, 0.82, 0.21)
# the old foghorn, looking at the door
for i, zz in enumerate((-7.02, -6.68)):
    pass
horn = np.linspace(0, 1, 12)
lathe((R, 'iron'), [(0.045 + 0.17 * h ** 2.4, h * 0.8) for h in horn], (-3.35, FY + 0.5, -6.02), 0.62, 16, rot([0, 0, 1], 82), 0.2, caps=False)
lathe((R, 'iron'), [(0.035 + 0.168 * h ** 2.4, h * 0.795) for h in horn][::-1], (-3.35, FY + 0.5, -6.02), 0.16, 16, rot([0, 0, 1], 82), 0.1, caps=False)
A[(R, 'iron')][-1][3][:] *= -1
_v, _f, *_r = A[(R, 'iron')][-1]
A[(R, 'iron')][-1] = (_v, _f[:, ::-1], *_r)
for x in (-3.5, -4.0 + .15):
    block((R, 'wood'), (x + .05, FY + 0.2, -6.02), (.04, .2, .16), 0.5, along='y', ch=.01)
stand(-3.62, -6.0, 0.36, 0.2)


# ---- what stands in the receiving room
R = 'front'


def sack(key, at, yaw, seed, size=(0.27, 0.19, 0.39), tone=0.62):
    """Lying on its side, slumped, sewn shut at the ends, with two ears to lift it by."""
    nu, nv = 22, 18
    u = np.linspace(-1, 1, nv)
    v, uv = [], []
    for a in u:
        full = (1 - min(1, abs(a)) ** 4.5) ** 0.5
        end = max(0, (abs(a) - .74) / .26)
        for k in range(nu + 1):
            t = 2 * np.pi * k / nu
            cx, cy = np.sin(t), np.cos(t)
            wr = .018 * np.sin(k * 5 * 2 * np.pi / nu + seed) * (abs(a) ** 3) * 3 + .012 * np.sin(a * 9 + cx * 4 + seed * 2.3)
            lump = 1 + .05 * np.sin(cx * 4 + a * 5 + seed * 1.9) + .04 * np.sin(cy * 5 - a * 7 + seed * 2.7) + wr
            x = np.sign(cx) * abs(cx) ** .75 * size[0] * max(full, end * .74) * lump
            y = np.sign(cy) * abs(cy) ** .8 * size[1] * max(full * (1 - end * .8), .03) * lump
            y = max(y, -size[1] * .88) - end * .04 - .03 * (1 - cx * cx) * (cy > 0) * np.cos(a * 1.5 + seed)
            v.append([x, y, a * size[2] + end * abs(cx) ** 5 * .05 * np.sign(a)])
            uv.append([t * .24 + seed, a * size[2] + seed * .7])
    f = [q for i in range(nv - 1) for k in range(nu) for q in ((i * (nu + 1) + k, i * (nu + 1) + k + 1, (i + 1) * (nu + 1) + k + 1), (i * (nu + 1) + k, (i + 1) * (nu + 1) + k + 1, (i + 1) * (nu + 1) + k))]
    v = np.array(v)
    want = v * [1, 1, .25]
    M = rot([0, 1, 0], yaw)
    n0 = len(v)
    v2, w2 = v @ M.T, want @ M.T
    # normals must agree where the sheet meets itself
    fn = np.cross(v2[np.array(f)[:, 1]] - v2[np.array(f)[:, 0]], v2[np.array(f)[:, 2]] - v2[np.array(f)[:, 0]])
    s = np.sign((fn * w2[np.array(f)].sum(1)).sum(1))
    n = np.zeros((n0, 3))
    for k in range(3):
        np.add.at(n, np.array(f)[:, k], fn * s[:, None])
    n = n.reshape(nv, nu + 1, 3)
    j = n[:, 0] + n[:, -1]
    n[:, 0] = n[:, -1] = j
    put(key, v2 + np.asarray(at, float), f, uv, tone + U(-.07, .07), 0.0, unit_rows(n.reshape(-1, 3)), w2)


k = (R, 'cloth')
for i, (x, y, zz, yaw) in enumerate([(5.68, .17, -6.32, 4), (5.13, .17, -6.28, -7), (5.7, .17, -5.86, 88), (5.12, .17, -5.76, 94), (5.45, .47, -6.22, 82), (5.62, .47, -5.8, 96), (5.42, .75, -6.0, 12)]):
    sack(k, (x, FY + y, zz), yaw, i + 1)
stand(5.4, -6.1, 0.6, 0.62)
for x in (4.95, 5.4, 5.85):
    pass

# the bench: vice, page, tools
bx, bz = 5.72, -7.55
for i in range(3):
    beam((R, 'wood'), (5.53 + i * .185, FY + .855, -8.22), (5.53 + i * .185, FY + .855 + U(-.003, .003), -6.92), .178, .045, U(.5, .66), .007)
for zz in (-8.12, -7.02):
    for x in (5.5, 5.92):
        block((R, 'wood'), (x, FY + .41, zz), (.04, .415, .04), .44, along='y', ch=.01)
    block((R, 'wood'), (5.71, FY + .72, zz), (.2, .05, .022), .42, ch=.007)
beam((R, 'wood'), (5.92, FY + .2, -8.1), (5.92, FY + .2, -7.04), .035, .07, .42, .008)
stand(5.72, -7.57, 0.28, 0.67)
M = rot([0, 1, 0], 8)
block((R, 'iron'), (5.62, FY + .95, -8.02), (.05, .07, .045), .42, M, .012, .4)
block((R, 'iron'), (5.54, FY + 1.0, -8.02), (.018, .05, .075), .5, M, .008, .4)
tube((R, 'iron'), [(5.5, FY + .95, -8.1), (5.5, FY + .95, -7.93)], .008, .6, 6)
lathe((R, 'iron'), [(.034, 0), (.042, .09), (.042, .094)], (5.8, FY + .88, -7.18), .7, 11)
for i in range(4):
    beam((R, 'iron'), (5.86 + i * .012, FY + .889, -7.86 + i * .07), (5.72 + i * .02, FY + .889, -7.84 + i * .08), .014, .012, .5, .003)
for i in range(7):  # tallow candles
    lathe((R, 'cloth'), [(.011, 0), (.012, .15 - .012 * (i % 3)), (.004, .16 - .012 * (i % 3))], (5.86 + (i % 3) * .028, FY + .895 + (i // 3) * .02, -7.45 + (i % 2) * .008), .95, 7, rot([1, 0, 0], 88))

# shelves across the back wall
for j, y in enumerate(shelf(R, 4.2, 5.95, -8.52, 0.34, (0.3, 0.85, 1.3, 1.72), 1)):
    x = 4.3
    while x < 5.85:
        kind = rng.random()
        zz = -8.52 + U(-.05, .05)
        r = U(.05, .08)
        if j == 0 and kind < .7:
            r = U(.1, .13)
            lathe((R, 'wood'), [(r * .86, 0), (r, .13), (r * .9, .26)], (x + .05, y, zz), .55, 16, groove=.004)
            lathe((R, 'iron'), [(r * .97 + .004, .05), (r * .985 + .005, .075)], (x + .05, y, zz), .4, 16, caps=False)
            x += .1
        elif kind < .34:
            tin(R, (x, y, zz), r, U(.12, .2), U(.35, .62))
        elif kind < .62:
            jar(R, (x, y, zz), r, U(.16, .24), U(.28, .46))
        elif kind < .82:
            block((R, 'wood'), (x + .03, y + .07, zz), (.09, .068, .11), .58, rot([0, 1, 0], U(-12, 12)), .006)
            x += .08
        else:
            sack((R, 'cloth'), (x + .05, y + .06, zz), 90 + U(-20, 20), j * 7 + x * 3, (.09, .06, .1))
            x += .08
        x += r * 2 + U(.02, .12)
stand(5.08, -8.52, 0.92, 0.2)
# the pegs behind the door
beam((R, 'wood'), (2.78, FY + 1.86, -5.56), (3.58, FY + 1.86, -5.56), .02, .09, .5, .006, up=(0, 0, 1))
for x in (2.95, 3.4):
    tube((R, 'iron'), [(x, FY + 1.86, -5.56), (x, FY + 1.85, -5.63), (x, FY + 1.885, -5.655)], .008, .5, 6)

# ---- walls and floors for feet
solid('walk', (0.65, FY - 0.1, -8.3), (5.6, 0.1, 3.1))
wall(3.45, 3.745, -5.5, -5.2)
wall(4.855, 5.15, -5.5, -5.2)
wall(2.0, 3.6, -5.52, -5.0)
wall(5.0, 6.5, -5.52, -5.0)
wall(2.3, 2.73, -8.9, -5.4)
wall(5.97, 6.3, -11.5, -5.4)
wall(2.3, IN_G - .5, -9.07, -8.73)
wall(IN_G + .5, 6.2, -9.07, -8.73)
wall(-1.2, 2.4, -9.07, -8.7)
wall(-1.2, 6.2, -11.6, -11.0)
wall(-1.37, -0.93, -11.4, IN_K - .5)
wall(-1.37, -0.93, IN_K + .5, -5.4)
wall(-5.0, -1.2, -5.83, -5.4)
wall(-5.0, -1.2, -11.0, -10.57)
wall(-5.0, -4.67, -11.0, OLD - .5)
wall(-5.0, -4.67, OLD + .5, -5.4)
solid('walk', (-4.85, FY + 2.65, OLD), (0.16, 0.38, 0.6))
solid('walk', (0.65, FY + 2.95, -8.3), (5.6, 0.1, 3.1))

# ---- behind the stones
at_x = lambda x: lambda z, y: (x, FY + y, z)
at_z = lambda z: lambda x, y: (x, FY + y, z)
plate(at_x(2.5), -8.9, -5.4, -1.3, 2.95, square(-7.9, -6.7, 0.95, 1.95))
plate(at_z(-8.9), -1.15, 6.12, -1.3, 2.95, over(IN_G, DOOR))
plate(at_x(-1.15), -11.4, -8.9, -0.2, 2.95, over(IN_K, DOOR))
plate(at_x(-1.15), -8.9, -5.4, -1.3, 2.95, square(-8.25, -7.0, 0.95, 1.95))
plate(at_x(6.12), -11.4, -5.4, -0.2, 2.95)
plate(at_x(-4.8), -11.4, -5.4, -0.2, 2.95, ([(OLD - 0.7, 2.46), (OLD + 0.7, 2.46)], -1))
plate(at_z(-11.4), -4.8, 6.12, -0.2, 2.95)
plate(at_z(-5.4), -4.8, 6.12, -0.2, 2.95, ([(3.72, 2.14), (4.88, 2.14)], -1))
plate(lambda x, z: (x, FY + 2.95, z), -4.8, 6.12, -11.4, -5.4)

# ---- things that move by themselves, each about its own middle
staves = [(0.243, 0), (0.262, .02), (0.283, .16), (0.298, .34), (0.302, .45), (0.298, .56), (0.283, .74), (0.262, .88), (0.243, .9)]
Y = V(0, -0.45, 0)
lathe(('cask', 'wood'), staves, Y, 0.55, 28, groove=0.0045, caps=False)
for e in (.045, .855):
    lathe(('cask', 'wood'), [(0.24, e - .008), (0.24, e + .008)], Y, 0.46, 20)
for h, r in ((.07, .2745), (.2, .29), (.31, .2985), (.59, .2985), (.7, .29), (.83, .2745)):
    lathe(('cask', 'iron'), [(r + .001, h - .021), (r + .007, h - .02), (r + .008, h + .02), (r + .002, h + .021)], Y, 0.42, 20, caps=False)
lathe(('cask', 'wood'), [(.024, 0), (.02, .022)], V(0, 0, .296), .7, 9, rot([1, 0, 0], 90))

# one stone out of the wall somebody put up: as wide as it is told to be
g = np.linspace(-1, 1, 5)
a, b = np.meshgrid(g, g)
a, b = a.ravel(), b.ravel()
f0 = [q for i in range(4) for j in range(4) for q in ((i * 5 + j, i * 5 + j + 1, i * 5 + j + 6), (i * 5 + j, i * 5 + j + 6, i * 5 + j + 5))]
real = V(0.21, 0.27, 0.45)
for ax in range(3):
    for s in (-1, 1):
        p = np.zeros((25, 3))
        p[:, ax], p[:, (ax + 1) % 3], p[:, (ax + 2) % 3] = s, a, b
        w = p / (np.abs(p) ** 7).sum(1, keepdims=True) ** (1 / 7)
        w *= 0.5 * (1 + 0.035 * np.sin(w[:, [0]] * 5.1 + w[:, [1]] * 3.3 + 1) + 0.03 * np.sin(w[:, [2]] * 6.3 - w[:, [1]] * 4.1))
        n = unit_rows(np.sign(p) * np.abs(p) ** 6)
        put(('rock', 'stone'), w, f0, (w * real)[:, [(ax + 1) % 3, (ax + 2) % 3]] * 0.95 + ax * 0.31 + s * 0.17, 0.72, 0.3, n, p)

# a hook on a chain, hanging from the origin
for i in range(6):
    a = np.linspace(0, 2 * np.pi, 11)[:-1]
    q = np.stack([.017 * np.cos(a), .031 * np.sin(a), 0 * a], 1)
    if i % 2:
        q = q[:, [2, 1, 0]]
    tube(('hook', 'iron'), q + V(0, -.03 - i * .047, 0), .0062, .5, 5, close=True)
a = np.linspace(np.pi * .5, -np.pi * .95, 12)
tube(('hook', 'iron'), np.concatenate([[(0, -.29, 0), (0, -.37, 0)], np.stack([.05 * np.cos(a), -.42 + .05 * np.sin(a), 0 * a], 1)]), np.concatenate([np.full(9, .009), np.linspace(.009, .002, 5)]), .55, 6)

# an oilskin on a peg, with nobody in it. From across a room it is not so clear
nu, nv = 34, 20
v, uv = [], []
for i in range(nv):
    h = i / (nv - 1)
    w = np.interp(h, [0, .05, .14, .4, .75, 1], [.07, .15, .235, .22, .25, .285])
    d = np.interp(h, [0, .05, .14, .4, .75, 1], [.05, .075, .11, .105, .12, .14])
    for k in range(nu + 1):
        a = 2 * np.pi * k / nu
        fold = 1 + h ** 1.3 * (.10 * np.sin(a * 5 + 1.3 + h) + .07 * np.sin(a * 9 + 2.2 * h + .6)) + .02 * np.sin(h * 14 + a * 3)
        v.append([w * np.sin(a) * fold, -1.18 * h - .02 * np.cos(a * 2) * h, d * np.cos(a) * fold - .02 * h])
        uv.append([a * .22, h * 1.2])
f = [q for i in range(nv - 1) for k in range(nu) for q in ((i * (nu + 1) + k, i * (nu + 1) + k + 1, (i + 1) * (nu + 1) + k + 1), (i * (nu + 1) + k, (i + 1) * (nu + 1) + k + 1, (i + 1) * (nu + 1) + k))]
v = np.array(v)
put(('coat', 'cloth'), v, f, uv, .30, .75, None, v * [1, 0, 1] + [0, .02, 0])
for s in (-1, 1):
    tube(('coat', 'cloth'), [(s * .17, -.10, 0), (s * .245, -.17, .0), (s * .29, -.38, .01), (s * .30, -.60, .03), (s * .29, -.78, .05)], np.array([.06, .072, .066, .062, .068]), .28, 11, wet=.75)
lathe(('coat', 'cloth'), [(.215, -.02), (.19, .012), (.125, .03), (.118, .07), (.095, .125), (.03, .15), (.001, .152)], (0, .02, .05), .26, 18, rot([1, 0, 0], 14), .8)
tube(('coat', 'cloth'), [(-.075, -.03, .10), (0, -.075, .125), (.075, -.03, .10)], .02, .2, 7, wet=.6)
for i in range(4):
    lathe(('coat', 'iron'), [(.011, 0), (.009, .006)], (.02, -.22 - i * .17, .108 + i * .004), .6, 8, rot([1, 0, 0], 90))

# the old door's leaf, in the space of its hinge
half = .488
n = 6
for i in range(n):
    s0, s1 = -half + i * 2 * half / n + .002, -half + (i + 1) * 2 * half / n - .002
    top = lambda s: 1.43 + np.sqrt(max(0, .9 ** 2 - (.9 - half + abs(s)) ** 2))
    t0, t1 = top(s0), top(s1)
    th = .04 + (i % 2) * .003
    q = [(x, y, half + .012 + s) for y, (a, b) in ((None, (s0, s1)),) for x, s, y in ((-.045 - th, a, 0), (-.045 + th, a, 0), (-.045 + th, b, 0), (-.045 - th, b, 0), (-.045 - th, a, t0), (-.045 + th, a, t0), (-.045 + th, b, t1), (-.045 - th, b, t1))]
    hexa(('leaf', 'wood'), q, U(.34, .5), .008)
for y in (.42, 1.38):
    beam(('leaf', 'iron'), (.008, y, .03), (.008, y, .82), .075, .02, .4, .006, up=(1, 0, 0))
    for e in (-1, 1):
        a = np.linspace(0, 4.2, 9)
        tube(('leaf', 'iron'), np.stack([np.full(9, .008), y + e * (.06 - .05 * np.cos(a)), .82 + .05 * np.sin(a)], 1), .009, .42, 5)
    for i in range(5):
        lathe(('leaf', 'iron'), [(.02, 0), (.014, .012), (.001, .018)], (.016, y, .1 + i * .165), .55, 7, rot([0, 0, 1], -90), caps=False)
for y in (.16, .68, .9, 1.62, 1.78):
    for i in range(6):
        zz = .012 + half - half + (i + .5) * 2 * half / n
        if y < 1.7 or .15 < zz < .85:
            lathe(('leaf', 'iron'), [(.013, 0), (.009, .009), (.001, .013)], (-.002, y, zz), .5, 6, rot([0, 0, 1], -90), caps=False)
for y in (.68, 1.62):
    for zz in (.58, .84):
        block(('leaf', 'iron'), (.03, y, zz), (.0375, .055, .025), .42, ch=.007)
a = np.linspace(0, 2 * np.pi, 17)[:-1]
tube(('leaf', 'iron'), np.stack([np.full(16, .02), 1.06 + .062 * np.cos(a), .84 + .062 * np.sin(a)], 1), .009, .5, 6, close=True)
tube(('bolt', 'iron'), [(0, 0, -.28), (0, 0, .28)], .0225, .52, 9)
tube(('bolt', 'iron'), [(0, 0, -.16), (.05, .02, -.16), (.085, .0, -.16)], .012, .55, 6)

# ------------------------------------------------------------------ the light nobody brought

ALONE = ('rock', 'cask', 'hook', 'coat', 'leaf', 'bolt')


def shade(keys, far, rays, floor=None):
    vs, fs, m = [], [], 0
    for k in keys:
        for v, f, *_ in A[k]:
            vs.append(v)
            fs.append(f + m)
            m += len(v)
    if floor is not None:
        q = np.array([(-3, floor, -3), (3, floor, -3), (3, floor, 3), (-3, floor, 3)], float)
        vs.append(q)
        fs.append(np.array([(0, 1, 2), (0, 2, 3)]) + m)
    tree = BVHTree.FromPolygons(np.concatenate(vs).tolist(), np.concatenate(fs).tolist())
    r = np.random.default_rng(4)
    i = np.arange(rays) + .5
    ph, z = np.pi * (1 + 5 ** .5) * i, np.sqrt(1 - i / rays)
    dome = np.stack([np.cos(ph) * np.sqrt(1 - z * z), np.sin(ph) * np.sqrt(1 - z * z), z], 1)
    for k in keys:
        new = []
        for v, f, uv, n, c in A[k]:
            a = np.empty(len(v))
            for j in range(len(v)):
                q = n[j]
                s = unit(np.cross(q, (0, 1, 0) if abs(q[1]) < .9 else (1, 0, 0)))
                d = dome @ np.stack([s, np.cross(q, s), q])
                o = Vector(v[j] + q * .012)
                t = 0.0
                for e in d:
                    h = tree.ray_cast(o, Vector(e), far)
                    if h[0] is not None:
                        t += 1 - (h[3] / far) ** .7
                a[j] = 1 - t / rays
            new.append((v, f, uv, n, np.column_stack([c[:, 0], a, c[:, 1]])))
        A[k] = new


rays = int(os.environ.get('RAYS', 28))
shade([k for k in A if k[0] not in ALONE], 1.5, rays)
for one in ALONE:
    shade([k for k in A if k[0] == one], .5, rays)

parts = []
for (room, stuff), g in sorted(A.items()):
    m, vs, fs, us, ns, cs = 0, [], [], [], [], []
    for v, f, uv, n, c in g:
        vs.append(v), fs.append(f + m), us.append(uv), ns.append(n), cs.append(c)
        m += len(v)
    c = np.concatenate(cs)
    parts.append((f'{room}_{stuff}', np.concatenate(vs).astype(F), np.concatenate(fs), np.column_stack([c, np.ones(len(c))]), unit_rows(np.concatenate(ns)), np.concatenate(us).astype(F)))
for kind in ('walk', 'block'):
    vs, fs, m = [], [], 0
    for q, c, h in B:
        if q != kind:
            continue
        s = np.array([(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float)
        v = c + s * h
        f = np.array([(0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5), (0, 4, 5), (0, 5, 1), (2, 3, 7), (2, 7, 6), (0, 2, 6), (0, 6, 4), (1, 5, 7), (1, 7, 3)])
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        bad = (fn * (v[f].mean(1) - c)).sum(1) < 0
        f[bad] = f[bad][:, ::-1]
        vs.append(v), fs.append(f + m)
        m += 8
    parts.append((kind, np.concatenate(vs).astype(F), np.concatenate(fs), None, None))
write_glb(os.path.join(out, 'store.glb'), parts)

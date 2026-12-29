"""Martin the boatman, sculpted as signed distance fields.

Units are metres, Y is up and he faces +Z, as in the game. `martin(pose)` returns the parts of one pose;
each part knows its distance field, its sampling box and voxel size, and what every point on it is made of.
"""
import numpy as np
from scipy import ndimage

F = np.float32
rng = np.random.default_rng(1900)
_noise = ndimage.gaussian_filter(rng.random((64, 64, 64)), 0.7, mode='wrap').astype(F)
_noise = (_noise - _noise.mean()) / (_noise.std() * 2.2)


def noise(p, f, seed=0.0):
    q = (np.asarray(p, F) * np.asarray(f, F) + F(seed * 7.31)) % 64
    return ndimage.map_coordinates(_noise, q.T, order=1, mode='grid-wrap')


def fbm(p, f, seed=0.0):
    f = np.asarray(f, F)
    return noise(p, f, seed) * 0.6 + noise(p, f * 2.1, seed + 3) * 0.3 + noise(p, f * 4.3, seed + 5) * 0.15


def V(*a):
    return np.array(a, F)


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ell(p, c, r, R=None):
    q = p - V(*c)
    if R is not None:
        q = q @ R
    r = V(*r)
    k0 = np.linalg.norm(q / r, axis=1)
    k1 = np.linalg.norm(q / (r * r), axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def cap(p, a, b, ra, rb=None):
    """Capsule whose radius runs from ra to rb."""
    rb = ra if rb is None else rb
    a, b = V(*a), V(*b)
    ba = b - a
    t = np.clip(((p - a) @ ba) / (ba @ ba), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ba, axis=1) - (ra + (rb - ra) * t)


def box(p, c, h, r=0.004, R=None):
    q = p - V(*c)
    if R is not None:
        q = q @ R
    d = np.abs(q) - (V(*h) - r)
    return np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(axis=1), 0) - r


def su(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def sd(a, b, k):
    """a with b carved out of it."""
    return -su(-a, b, k)


def rot(axis, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    m = {'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis]
    return np.array(m, F)


# colour (sRGB) and roughness of what he is made of
STUFF = {
    'skin': ((0.52, 0.42, 0.36), 0.62),
    'eye': ((0.62, 0.62, 0.58), 0.18),
    'iris': ((0.09, 0.10, 0.11), 0.12),
    'beard': ((0.46, 0.46, 0.45), 0.92),
    'cap': ((0.105, 0.115, 0.135), 0.95),
    'peak': ((0.05, 0.052, 0.058), 0.34),
    'braid': ((0.23, 0.22, 0.19), 0.7),
    'oilskin': ((0.300, 0.280, 0.235), 0.46),
    'lining': ((0.10, 0.10, 0.10), 0.9),
    'button': ((0.36, 0.33, 0.26), 0.35),
    'belt': ((0.13, 0.095, 0.07), 0.55),
    'navy': ((0.135, 0.155, 0.20), 0.94),
    'drowned': ((0.60, 0.63, 0.63), 0.40),
    'void': ((0.012, 0.012, 0.014), 0.30),
    'weed': ((0.050, 0.055, 0.058), 0.28),
    'rag': ((0.085, 0.098, 0.125), 0.55),
    'scarf': ((0.34, 0.15, 0.13), 0.97),
    'wool': ((0.21, 0.215, 0.215), 0.97),
    'trouser': ((0.16, 0.16, 0.17), 0.95),
    'boot': ((0.115, 0.100, 0.088), 0.42),
}


class Part:
    def __init__(self, name, lo, hi, voxel, fields, blend, tris):
        self.name, self.lo, self.hi, self.voxel, self.fields, self.blend, self.tris = name, lo, hi, voxel, fields, blend, tris

    def dist(self, p):
        return self.blend(self.fields(p))

    def stuff(self, p):
        f = self.fields(p)
        names = list(f)
        i = np.argmin(np.stack([f[n][0] for n in names]), axis=0)
        return names, i


# ------------------------------------------------------------------ head


def head_fields(H):
    """Head, in its own frame about H: the point between the ears."""

    def fields(P):
        p = P - H
        m = p.copy()
        m[:, 0] = np.abs(m[:, 0])  # mirrored; the asymmetry comes from the noise
        x, y, z = p.T
        skull = ell(p, (0, 0.036, -0.014), (0.077, 0.092, 0.096))
        jaw = ell(p, (0, -0.050, 0.030), (0.055, 0.066, 0.058))
        d = su(skull, jaw, 0.06)
        d = su(d, ell(m, (0.043, -0.012, 0.058), (0.023, 0.015, 0.022)), 0.022)  # cheekbone
        d = su(d, cap(m, (0.0, 0.027, 0.083), (0.043, 0.027, 0.066), 0.0105, 0.008), 0.016)  # brow
        d = sd(d, ell(m, (0.031, 0.008, 0.096), (0.018, 0.0135, 0.018)), 0.016)  # socket
        d = sd(d, ell(m, (0.040, -0.045, 0.082), (0.017, 0.024, 0.014)), 0.022)  # hollow cheek
        d = su(d, cap(p, (0, 0.020, 0.086), (0, -0.017, 0.111), 0.0078, 0.0115), 0.012)  # nose
        d = su(d, ell(p, (0, -0.021, 0.111), (0.0112, 0.0095, 0.0095)), 0.006)
        d = su(d, ell(m, (0.0125, -0.025, 0.100), (0.0075, 0.0075, 0.0105)), 0.005)
        d = sd(d, ell(m, (0.006, -0.0335, 0.106), (0.0030, 0.0028, 0.0035)), 0.003)
        d = su(d, cap(m, (0.016, -0.026, 0.094), (0.036, -0.047, 0.078), 0.007, 0.006), 0.012)  # fold beside the nose
        # lids: a hood of skin over each eye, and a bag beneath
        lid = ell(m, (0.0312, 0.0085, 0.0735), (0.0166, 0.0142, 0.0148))
        lid = np.maximum(lid, -(y - 0.0060 - 0.10 * (m[:, 0] - 0.031)))
        d = su(d, lid, 0.005)
        low = ell(m, (0.0312, 0.0065, 0.0730), (0.0166, 0.0135, 0.0148))
        low = np.maximum(low, y - 0.0005)
        d = su(d, low, 0.005)
        d = su(d, cap(m, (0.021, -0.0085, 0.0855), (0.043, -0.0075, 0.0745), 0.0032, 0.003), 0.006)
        ear = ell(m, (0.079, 0.000, -0.010), (0.0085, 0.030, 0.018), rot('z', -10))
        ear = sd(ear, ell(m, (0.088, 0.003, -0.007), (0.006, 0.019, 0.010)), 0.005)
        d = su(d, ear, 0.006)
        d = su(d, cap(p, (0, -0.05, -0.02), (0, -0.17, -0.025), 0.049, 0.054), 0.03)  # neck
        # weather: crow's feet, and pores
        crow = ss(0.040, 0.052, m[:, 0]) * ss(0.072, 0.055, m[:, 0]) * ss(0.03, 0.0, np.abs(y - 0.004)) * ss(0.02, 0.05, z)
        skin = d + 0.0011 * crow * np.sin((y - 0.35 * (m[:, 0] - 0.045)) * 900) - 0.0011 * fbm(p, 190, 1) - 0.0012 * fbm(p, 55, 2)
        eye = ell(m, (0.0312, 0.0065, 0.0735), (0.0128, 0.0128, 0.0128))
        look = np.hypot(m[:, 0] - 0.0302, y - 0.0050) + (z < 0.05)
        iris = eye + np.where(look < 0.0062, -0.0003, 0.004)
        eye = eye + np.where(look < 0.0062, 0.004, 0)

        # beard: full, combed down by weather, split into locks
        b = ell(p, (0, -0.084, 0.056), (0.062, 0.050, 0.047))
        b = su(b, ell(p, (0.004, -0.116, 0.066), (0.048, 0.045, 0.036)), 0.03)
        b = su(b, cap(m, (0.071, 0.020, 0.006), (0.058, -0.062, 0.034), 0.0105, 0.020), 0.022)
        b = sd(b, ell(p, (0, -0.0475, 0.108), (0.019, 0.0055, 0.016)), 0.008)  # mouth
        q = p.copy()
        q[:, 0] += 0.010 * noise(p, (26, 9, 26), 11)
        lock = fbm(q, (120, 15, 120), 12)
        b = b - 0.0085 * lock * ss(0.03, -0.09, y) - 0.0035 * noise(q, (300, 26, 300), 13)
        t = cap(m, (0.004, -0.0355, 0.1035), (0.041, -0.066, 0.080), 0.0112, 0.0070)  # moustache
        t = t - 0.0036 * fbm(q, (150, 60, 190), 14)
        beard = su(b, t, 0.005)
        brow = cap(m, (0.012, 0.0305, 0.0925), (0.047, 0.0305, 0.0705), 0.0052, 0.0036) - 0.0034 * noise(p, (420, 130, 260), 15)
        hair = ell(p, (0, 0.010, -0.034), (0.083, 0.088, 0.083)) - 0.004 * fbm(q, (110, 16, 110), 16)
        hair = np.maximum(hair, z - 0.012 + 0.25 * y)
        return {'skin': (skin, 0.0), 'eye': (eye, 0), 'iris': (iris, 0), 'beard': (np.minimum(np.minimum(beard, brow), hair), 0)}

    def blend(f):
        d = su(f['skin'][0], f['beard'][0], 0.004)
        return np.minimum(np.minimum(d, f['eye'][0]), f['iris'][0])

    return fields, blend


def cap_fields(H):
    T = rot('x', 3) @ rot('z', 3)  # worn a little down and to one side

    def fields(P):
        p = (P - H - V(0, 0.055, 0)) @ T
        x, y, z = p.T
        r = np.hypot(x / 0.0865, (z + 0.008) / 0.1035)
        band = np.maximum((r - 1) * 0.0865, np.abs(y - 0.014) - 0.021)
        band = band - 0.0016 * fbm(p, 160, 21)
        slump = 0.012 * np.sin(np.arctan2(x, z) * 2 + 0.8) + 0.006 * np.sin(np.arctan2(x, z) * 5)
        crown = ell(p, (0.003, 0.049, -0.012), (0.114, 0.0315, 0.127))
        crown = crown + slump * ss(0.05, 0.11, np.hypot(x, z)) * 0.55 - 0.0036 * fbm(p, (38, 38, 38), 22) - 0.0009 * noise(p, 420, 23)
        crown = su(crown, ell(p, (0, 0.028, -0.008), (0.092, 0.034, 0.108)), 0.014)
        seam = np.abs(np.hypot(x / 0.112, (z + 0.012) / 0.125) - 0.965)
        crown = crown - 0.0018 * ss(0.03, 0.0, seam)
        # hollow, so his head fits in it
        inner = np.maximum((r - 1) * 0.0865 + 0.0055, y - 0.03)
        band, crown = np.maximum(band, -inner), np.maximum(crown, -inner)
        py = y - 0.0015 + 0.30 * np.maximum(z - 0.085, 0) + 2.3 * x * x
        plan = np.hypot(x / 0.077, (z - 0.066) / 0.074) - 1
        peak = np.maximum(np.maximum(np.abs(py) - 0.0026, plan * 0.07), 0.050 - z)
        rim = np.maximum(np.abs(plan * 0.07 + 0.002) - 0.0025, np.abs(py) - 0.0040)
        peak = np.minimum(peak, np.maximum(rim, 0.050 - z))
        cord = np.maximum(np.abs(r * 0.0865 - 0.0885) - 0.0030, np.abs(y - 0.0085) - 0.0036)
        cord = np.maximum(cord, 0.025 - z) - 0.0012 * np.sin((np.arctan2(x, z) * 0.09 + y) * 1500)
        knob = np.linalg.norm(np.stack([np.abs(x) - 0.082, y - 0.0085, z - 0.028], 1), axis=1) - 0.0062
        return {'cap': (np.minimum(band, crown), 0), 'peak': (peak, 0), 'braid': (np.minimum(cord, knob), 0)}

    return fields, lambda f: np.minimum(np.minimum(f['cap'][0], f['peak'][0]), f['braid'][0])


# ------------------------------------------------------------------ hands


def hand_fields(W, along, normal, grip):
    """A fist closed round a handle. W is the wrist; the handle runs along `grip` through W + .075 along + .036 normal."""
    B = np.stack([along, normal, grip], 1).astype(F)

    def fields(P):
        p = (P - W) @ B
        a, n, g = p.T
        C = V(0.075, 0.036, 0)
        palm = ell(p, (0.050, 0.004, 0.0), (0.050, 0.0165, 0.044))
        palm = su(palm, ell(p, (0.030, 0.010, -0.026), (0.030, 0.018, 0.020)), 0.016)
        palm = su(palm, cap(p, (-0.035, 0, 0), (0.02, 0, 0), 0.030, 0.029), 0.02)
        wool, bare = palm, np.full(len(p), 9.0, F)
        for i, (gz, r) in enumerate([(-0.0315, 0.0112), (-0.0105, 0.0118), (0.0105, 0.0113), (0.0305, 0.0098)]):
            R = 0.0215 + r
            pts = [C + V(np.cos(t) * R, np.sin(t) * R, 0) + V(0, 0, gz * (1 - 0.05 * k)) for k, t in enumerate(np.radians([-88, -18, 58, 128]))]
            f0 = cap(p, pts[0], pts[1], r + 0.0012, r + 0.0008)
            wool = su(wool, f0, 0.007)
            f1 = cap(p, pts[1] * 0.45 + pts[2] * 0.55, pts[2], r - 0.0012, r - 0.0014)
            f2 = cap(p, pts[2], pts[3], r - 0.0014, r - 0.003)
            wool = su(wool, cap(p, pts[1], pts[1] * 0.42 + pts[2] * 0.58, r + 0.0006, r + 0.0008), 0.003)
            bare = np.minimum(bare, su(f1, f2, 0.002))
        th = [V(0.018, 0.016, -0.036), V(0.048, 0.040, -0.052), V(0.072, 0.066, -0.040), V(0.082, 0.072, -0.016)]
        wool = su(wool, cap(p, th[0], th[1], 0.0165, 0.0135), 0.012)
        bare = np.minimum(bare, su(cap(p, th[1], th[2], 0.0118, 0.0112), cap(p, th[2], th[3], 0.0112, 0.0095), 0.003))
        wool = wool - 0.0009 * np.sin(a * 700) * np.cos(g * 700) - 0.0012 * fbm(p, 90, 31)
        cuffw = np.maximum(cap(p, (-0.05, 0, 0), (0.004, 0, 0), 0.0345) - 0.0014 * np.sin(np.arctan2(n, g) * 22), a - 0.006)
        bare = bare - 0.0006 * fbm(p, 200, 32)
        return {'wool': (np.minimum(wool, cuffw), 0), 'skin': (bare, 0)}

    return fields, lambda f: su(f['wool'][0], f['skin'][0], 0.0015)


# ------------------------------------------------------------------ coat


def coat_fields(J, seated):
    prof_y = np.array([0.40, 0.55, 0.78, 0.92, 1.02, 1.12, 1.26, 1.38, 1.46, 1.52, 1.60], F)
    prof_x = np.array([0.268, 0.252, 0.220, 0.200, 0.186, 0.190, 0.208, 0.205, 0.165, 0.095, 0.070], F)
    prof_z = np.array([0.205, 0.192, 0.172, 0.158, 0.146, 0.150, 0.160, 0.142, 0.112, 0.090, 0.072], F)
    dy = J['hip'][1] - 0.92  # seated, the whole trunk comes down with the hips

    def fields(P):
        p = P - V(0, dy, 0)
        x, y, z = p.T
        rx, rz = np.interp(y, prof_y, prof_x), np.interp(y, prof_y, prof_z)
        th = np.arctan2(x / rx, z / rz)
        rad = np.hypot(x / rx, z / rz)
        body = (rad - 1) * np.minimum(rx, rz) * 0.92
        body = np.maximum(body, y - 1.545)
        belly = ell(p, (0, 1.08, 0.045), (0.165, 0.16, 0.135))
        body = su(body, belly, 0.05)
        body = su(body, ell(p, (0, 1.33, -0.055), (0.17, 0.13, 0.10)), 0.05)  # an oarsman's back
        warp = fbm(p, (7, 5, 7), 41)
        if seated:
            hem = J['hip'][1] - dy - 0.10
            body = np.maximum(body, hem - y)
        else:
            flare = ss(0.95, 0.5, y)
            body = body - 0.012 * flare * np.sin(th * 7 + warp * 3.0)
            shell = np.maximum(body, -(body + 0.011))
            body = np.where(y < 0.86, shell, body)
            body = np.maximum(body, 0.505 + 0.012 * np.sin(th * 3 + 1) - y)
            slit = np.maximum(np.abs(x - 0.035 - 0.12 * (0.86 - y)) - 0.006 - 0.16 * np.maximum(0.86 - y, 0), np.maximum(-z, y - 0.86))
            body = sd(body, slit, 0.01)
        # sleeves
        d = body
        for s in ('L', 'R'):
            S, E, W = J['shoulder' + s], J['elbow' + s], J['wrist' + s]
            up = cap(P, S, E, 0.071, 0.061)
            lo = cap(P, E, W - unit(W - E) * 0.012, 0.061, 0.050)
            arm = su(up, lo, 0.03)
            # cloth gathers in rings where the arm bends
            ax = unit(W - E)
            along = (P - E) @ ax
            au = (P - E) @ unit(S - E)
            gather = np.exp(-(along / 0.075) ** 2) * (along > 0) + np.exp(-(au / 0.085) ** 2) * (along <= 0)
            rings = np.sin((np.where(along > 0, along, -au) + 0.020 * fbm(P, (9, 9, 9), 42)) * 190)
            arm = arm - 0.0055 * gather * rings - 0.0065 * fbm(P, (11, 7, 11), 43)
            cuff = cap(P, W - ax * 0.062, W - ax * 0.010, 0.0535, 0.0560)
            cuff = np.maximum(cuff, np.abs((P - W) @ ax + 0.036) - 0.030)
            hole = cap(P, W - ax * 0.05, W + ax * 0.06, 0.041)
            arm = np.maximum(np.minimum(arm, cuff), (P - W) @ ax + 0.007)
            arm = sd(arm, hole, 0.004)
            d = su(d, arm, 0.045)
        # storm flap over the shoulders
        cape = ss(1.300, 1.306, y + 0.035 * np.cos(th * 2) + 0.004 * np.sin(th * 9)) * ss(0.40, 0.30, np.abs(x))
        d = d - 0.0062 * cape
        # the front laps over, left on right
        front = (z > 0) * ss(1.50, 1.47, y)
        edge = 0.070 - 0.10 * np.maximum(y - 1.30, 0)
        lap = front * (ss(edge + 0.002, edge - 0.002, x)) * ss(-0.14, -0.12, x)
        d = d - 0.0060 * lap
        # creases drawn in to the belt, long ones down the back
        by = y - 1.005 - 0.10 * (z * 0.12)
        pinch = np.exp(-(by / 0.10) ** 2)
        d = d - 0.0050 * pinch * np.sin(th * 15 + warp * 5) - 0.0085 * fbm(p, (6, 4, 6), 44) * ss(1.5, 1.3, y)
        d = d - 0.0012 * fbm(p, (45, 45, 45), 45)
        lining = d + 0.007
        if not seated:
            lining = np.where((y < 0.86) & (body > -0.012), np.where(rad < 0.965, d - 0.002, d + 0.004), lining)
        for s in (-1, 1):
            # pocket flaps
            c = V(s * 0.128, 0.885, 0.118)
            fl = box(p, c, (0.056, 0.022, 0.016), 0.004, rot('y', s * 48))
            if not seated:
                d = np.minimum(d, np.maximum(fl, d - 0.0075))
        # belt and buckle
        belt = np.maximum(np.maximum(np.abs(by) - 0.0205, d - 0.0075), body - 0.014)
        buck = box(p, (-0.012, 1.007, 0.197), (0.026, 0.026, 0.012), 0.004)
        buck = sd(buck, box(p, (-0.010, 1.007, 0.20), (0.016, 0.017, 0.03), 0.002), 0.002)
        buttons = buck
        for by0 in (1.10, 1.19, 1.28, 1.37):
            for bx in (0.045, -0.060):
                q = p - V(bx, by0, 0)
                near = np.hypot(q[:, 0], q[:, 1])
                disc = np.maximum(near - 0.0115, np.abs(d - 0.0035) - 0.0035)
                disc = sd(disc, np.maximum(near - 0.0065, 0.0052 - d), 0.001)
                buttons = np.minimum(buttons, np.where(z > 0, disc, 1.0))
        # collar, turned up against the weather and open at the throat
        q = p - V(0, 1.52, -0.004)
        cy = q[:, 1]
        cr = np.hypot(q[:, 0] / 1.0, q[:, 2] / 1.06)
        ca = np.abs(np.arctan2(q[:, 0], q[:, 2]))
        want = 0.092 + 0.30 * np.maximum(cy, 0) + 0.004 * np.sin(ca * 5 + 1)
        col = np.abs(cr - want) - 0.0052
        col = np.maximum(col, cy - 0.088 + 0.045 * ss(1.4, 0.5, ca))
        col = np.maximum(col, -0.055 - cy)
        col = np.maximum(col, (0.42 + 1.2 * np.maximum(cy, 0) - ca) * 0.09)
        d = su(d, col, 0.012)
        # scarf stuffed in the neck
        sc = np.full(len(p), 9.0, F)
        for k, (yy, rr) in enumerate([(1.500, 0.030), (1.543, 0.027)]):
            ring = np.hypot(np.hypot(q[:, 0], q[:, 2] - 0.006) - 0.068, y - yy - 0.012 * np.sin(np.arctan2(x, z) * 2 + k * 2) - 0.10 * -q[:, 2] * 0.5) - rr
            sc = np.minimum(sc, ring)
        sc = su(sc, cap(p, (0.018, 1.50, 0.085), (0.034, 1.40, 0.140), 0.028, 0.024), 0.02)
        sc = sc - 0.0012 * np.sin((y + 0.5 * x) * 700) - 0.004 * fbm(p, (22, 22, 22), 46)
        return {'oilskin': (d, 0), 'lining': (lining, 0), 'belt': (belt, 0), 'button': (buttons, 0), 'scarf': (sc, 0)}

    def blend(f):
        d = f['oilskin'][0]
        for k in ('belt', 'button', 'scarf'):
            d = np.minimum(d, f[k][0])
        return d

    return fields, blend


# ------------------------------------------------------------------ legs


def leg_fields(J, seated):
    def fields(P):
        tr = np.full(len(P), 9.0, F)
        bt = np.full(len(P), 9.0, F)
        for s in ('L', 'R'):
            Hh, K, A = J['hip' + s], J['knee' + s], J['ankle' + s]
            toe = unit(V(J['toe' + s][0], 0, J['toe' + s][2]))
            sg = 1 if s == 'L' else -1
            leg = su(cap(P, Hh, K, 0.088, 0.066), cap(P, K, A, 0.066, 0.056), 0.035)
            al = (P - K) @ unit(A - K)
            leg = leg - 0.007 * fbm(P, (10, 8, 10), 51 + sg) - 0.0045 * np.exp(-(al / 0.09) ** 2) * np.sin(al * 150 + 3 * fbm(P, 9, 52))
            tr = su(tr, leg, 0.02) if s == 'R' else leg
            ax = unit(A - K)
            a = (P - A) @ ax  # 0 at the ankle, negative up the shin
            shaft = cap(P, K + ax * 0.085, A, 0.0725, 0.058)
            fold = np.abs(np.linalg.norm((P - A) - a[:, None] * ax, axis=1) - 0.076) - 0.006
            top = -np.linalg.norm(A - K) + 0.072
            fold = np.maximum(fold, np.abs(a - top - 0.026) - 0.026)
            crumple = np.exp(-((a + 0.045) / 0.06) ** 2)
            shaft = np.maximum(shaft, top - a) - 0.0055 * crumple * np.sin(a * 170 + 4 * fbm(P, 8, 53))
            sole = J['sole' + s]
            side = V(toe[2], 0, -toe[0])
            q = np.stack([(P - A) @ side, P[:, 1] - sole, (P - A) @ toe], 1)
            foot = cap(q, (0, 0.058, -0.030), (0.004 * sg, 0.044, 0.150), 0.049, 0.046)
            foot = su(foot, ell(q, (0.004 * sg, 0.040, 0.150), (0.050, 0.042, 0.058)), 0.02)
            foot = su(foot, cap(q, (0, 0.09, 0.0), (0, 0.075, 0.09), 0.045, 0.034), 0.03)
            boot = su(np.minimum(shaft, fold), foot, 0.03) - 0.0025 * fbm(P, (28, 28, 28), 54)
            plan = np.minimum(np.hypot(q[:, 0] / 0.054, (q[:, 2] - 0.125) / 0.088) - 1, np.maximum(np.abs(q[:, 0]) - 0.043, np.abs(q[:, 2] - 0.045) - 0.105) / 0.05)
            plan = np.minimum(plan, np.hypot(q[:, 0] / 0.046, (q[:, 2] + 0.050) / 0.040) - 1)
            slab = np.maximum(plan * 0.05, np.abs(q[:, 1] - 0.010) - 0.010)
            heel = np.maximum(slab, 9 * (q[:, 2] - 0.012))
            boot = np.maximum(boot, 0.016 - q[:, 1])
            arch = np.maximum(np.hypot(q[:, 1] + 0.004, (q[:, 2] - 0.035)) - 0.020, np.abs(q[:, 0]) - 0.1)
            boot = np.minimum(boot, np.maximum(np.minimum(slab, heel), -arch))
            bt = np.minimum(bt, boot)
        out = {'trouser': (tr, 0), 'boot': (bt, 0)}
        if seated:
            # The skirts of the coat, laid over his thighs and hanging off the knee
            x, y, z = P.T
            lap = np.full(len(P), 9.0, F)
            for s in ('L', 'R'):
                Hh, K = J['hip' + s], J['knee' + s]
                k2 = K - unit(K - Hh) * 0.030
                lap = su(lap, cap(P, Hh, k2, 0.128, 0.097), 0.075)
                lap = su(lap, cap(P, k2, k2 + V(0.012 * (1 if s == 'L' else -1), -0.085, 0.020), 0.097, 0.090), 0.03)
            hipc = J['hip']
            lap = su(lap, ell(P, hipc + V(0, 0.03, -0.03), (0.215, 0.125, 0.165)), 0.05)
            drape = np.sin(x * 38 + 6 * fbm(P, (5, 5, 5), 55)) * ss(hipc[1] + 0.16, hipc[1] - 0.02, y)
            lap = lap - 0.0075 * drape - 0.008 * fbm(P, (9, 9, 6), 56)
            shell = np.maximum(lap, -(lap + 0.012))
            knee_z = J['kneeL'][2]
            under = J['kneeL'][1] - 0.105 + 0.02 * np.sin(x * 21)
            low = np.where(z > knee_z - 0.08, under, hipc[1] - 0.105)
            shell = np.maximum(np.where(z > 0.12, shell, lap), low - y)
            gap = np.maximum(np.abs(x - 0.02 - 0.05 * (z - 0.1)) - 0.004 - 0.16 * np.maximum(z - 0.24, 0), 0.20 - z)
            shell = sd(shell, gap, 0.012)
            shell = shell - 0.0012 * fbm(P, (45, 45, 45), 57)
            out['oilskin'] = (np.maximum(shell, 0.0 + y - hipc[1] - 0.20), 0)
        return out

    def blend(f):
        d = np.minimum(f['trouser'][0], f['boot'][0])
        return np.minimum(d, f['oilskin'][0]) if 'oilskin' in f else d

    return fields, blend


# ------------------------------------------------------------------ poses

UPPER, FORE = 0.29, 0.262


def bend(S, W, pole, a=UPPER, b=FORE):
    """Elbow of a two-bone arm from S to W, bulging toward `pole`."""
    d = W - S
    L = min(np.linalg.norm(d), (a + b) * 0.999)
    n = unit(d)
    c = (a * a - b * b + L * L) / (2 * L)
    h = np.sqrt(max(a * a - c * c, 0))
    side = unit(pole - n * (pole @ n))
    return S + n * c + side * h


def joints(pose):
    J = {}
    if pose == 'stand':
        J['hip'] = V(0, 0.92, 0)
        for s, sg in (('L', 1), ('R', -1)):
            J['shoulder' + s] = V(sg * 0.188, 1.412, -0.005)
            J['wrist' + s] = V(sg * 0.375, 0.905, 0.035)
            J['elbow' + s] = bend(J['shoulder' + s], J['wrist' + s], V(sg * 0.4, 0, -1))
            J['hip' + s] = V(sg * 0.092, 0.92, 0)
            J['knee' + s] = V(sg * 0.105, 0.50, 0.012)
            J['ankle' + s] = V(sg * 0.112, 0.105, -0.015)
            J['toe' + s] = V(sg * 0.22, 0, 1)
            J['sole' + s] = 0.0
            al = unit(J['wrist' + s] - J['elbow' + s])
            nr = V(-sg, 0, 0.15)
            nr = unit(nr - al * (al @ nr))
            J['hand' + s] = (al, nr, unit(np.cross(al, nr)) * sg)
    else:
        J['hip'] = V(0, 0.478, 0)
        for s, sg in (('L', 1), ('R', -1)):
            J['shoulder' + s] = V(sg * 0.188, 0.970, -0.005)
            al = unit(V(-sg * 0.10, -0.12, 1))
            g = V(sg, 0, 0)
            g = unit(g - al * (al @ g))
            nr = unit(np.cross(g, al)) * sg
            nr = nr if nr[1] < 0 else -nr
            C = V(sg * 0.235, 0.775, 0.44)
            J['wrist' + s] = C - al * 0.075 - nr * 0.036
            J['elbow' + s] = bend(J['shoulder' + s], J['wrist' + s], V(sg * 0.75, -1, -0.35))
            J['hand' + s] = (al, nr, -g * sg)
            J['hip' + s] = V(sg * 0.095, 0.478, 0.0)
            J['knee' + s] = V(sg * 0.150, 0.482, 0.415)
            J['ankle' + s] = V(sg * 0.150, 0.098, 0.545)
            J['toe' + s] = V(sg * 0.16, 0, 1)
            J['sole' + s] = 0.0
    J['head'] = V(0, J['hip'][1] + 0.770, 0.022)
    return J


def sleeve_fields(W, al):
    """The keeper's own sleeve: heavy navy cloth, with the cuff turned back."""

    def fields(P):
        a = (P - W) @ al
        d = cap(P, W - al * 0.42, W - al * 0.012, 0.066, 0.046)
        d = d - 0.0060 * fbm(P, (11, 11, 11), 61) - 0.0030 * np.exp(-((a + 0.13) / 0.06) ** 2) * np.sin(a * 150 + 4 * fbm(P, 8, 62))
        cuff = np.maximum(cap(P, W - al * 0.10, W - al * 0.008, 0.0535, 0.0515), np.abs(a + 0.047) - 0.036) - 0.0012 * fbm(P, 60, 63)
        d = np.maximum(np.minimum(d, cuff), a + 0.008)
        d = sd(d, cap(P, W - al * 0.06, W + al * 0.06, 0.0395), 0.004)
        return {'navy': (d - 0.0006 * noise(P, 420, 64), 0)}

    return fields, lambda f: f['navy'][0]


def keepers_hand():
    """The player's right hand, closed on the bail of a lantern. The middle of the grip is the origin."""
    al = unit(V(-0.22, 0.42, -1))
    g = V(1, 0, 0)
    g = unit(g - al * (al @ g))
    nr = unit(np.cross(al, g))
    nr = nr if nr[1] < 0 else -nr
    W = -al * 0.075 - nr * 0.036
    f, b = hand_fields(W, al, nr, g)
    c = W + al * 0.04 + nr * 0.02
    parts = [Part('handR', c - 0.105, c + 0.105, 0.0018, f, b, 1500)]
    f, b = sleeve_fields(W, al)
    e = W - al * 0.40
    parts.append(Part('sleeve', np.minimum(W, e) - 0.085, np.maximum(W, e) + 0.085, 0.0028, f, b, 700))
    return {'head': W, 'hip': W}, parts


# ------------------------------------------------------------------ the other one


def other_joints():
    J = {'hip': V(0, 1.02, 0), 'head': V(0.0, 1.90, 0.045)}
    for s, sg in (('L', 1), ('R', -1)):
        J['shoulder' + s] = V(sg * 0.195, 1.535, -0.005)
        J['elbow' + s] = V(sg * 0.262, 1.105, -0.035)
        J['wrist' + s] = V(sg * 0.238, 0.690, 0.075)
    return J


def other_head(H):
    """Long and smooth, no brow, the eyes too far apart, and a jaw that has come down much too low."""

    def fields(P):
        p = P - H
        m = p.copy()
        m[:, 0] = np.abs(m[:, 0])
        x, y, z = p.T
        d = ell(p, (0, 0.045, -0.012), (0.086, 0.118, 0.104))
        d = su(d, ell(p, (0, -0.075, 0.030), (0.054, 0.108, 0.066)), 0.07)
        d = su(d, cap(m, (0.045, -0.005, 0.066), (0.068, 0.000, 0.028), 0.013, 0.010), 0.030)  # cheekbone, nothing under it
        d = sd(d, ell(m, (0.056, -0.075, 0.066), (0.022, 0.058, 0.030)), 0.034)
        d = sd(d, ell(m, (0.092, 0.050, 0.028), (0.020, 0.042, 0.046)), 0.030)  # temples
        d = sd(d, ell(m, (0.044, 0.030, 0.098), (0.026, 0.031, 0.034), rot('z', -12)), 0.013)  # sockets
        d = su(d, cap(p, (0, 0.030, 0.088), (0.002, -0.014, 0.101), 0.0065, 0.0090), 0.016)  # what is left of a nose
        d = sd(d, cap(m, (0.0055, -0.022, 0.108), (0.0085, -0.014, 0.102), 0.0036), 0.004)
        gape = ell(p, (0.004, -0.106, 0.098), (0.025, 0.057, 0.050), rot('z', 4))
        whole = d
        d = sd(d, gape, 0.010)
        d = su(d, np.maximum(np.abs(gape) - 0.0045, np.abs(whole + 0.001) - 0.0045), 0.007)
        neck = cap(p, (0, -0.07, -0.022), (0, -0.40, -0.050), 0.042, 0.052)
        neck = su(neck, cap(m, (0.040, -0.075, -0.012), (0.012, -0.345, 0.004), 0.0095, 0.0085), 0.014)  # cords
        neck = su(neck, cap(p, (0, -0.14, 0.012), (0, -0.33, -0.004), 0.013, 0.012) - 0.0016 * np.sin(y * 420), 0.012)
        d = su(d, neck, 0.026)
        crease = np.exp(-((gape - 0.014) / 0.006) ** 2) * np.sin(np.arctan2(x, y + 0.10) * 26 + 5 * fbm(p, 20, 80))
        d = d - 0.0011 * crease - 0.0013 * fbm(p, 48, 81) - 0.0007 * fbm(p, 170, 82)
        pit = ell(m, (0.044, 0.030, 0.057), (0.0235, 0.027, 0.0165))
        back = ell(p, (0.004, -0.106, 0.046), (0.023, 0.054, 0.0165))
        void = np.minimum(pit, back)
        # hair, wet through and stuck to him
        q = p.copy()
        q[:, 0] += 0.012 * noise(p, (14, 5, 14), 83)
        lock = fbm(q, (95, 9, 95), 84)
        h = ell(p, (0, 0.050, -0.018), (0.089, 0.121, 0.106)) - 0.0035 - 0.0075 * lock
        part = np.abs(x + 0.012 + 0.02 * noise(p, 12, 85))
        bare = 0.090 - y - 1.35 * part + 0.022 * lock  # the hairline falls away either side of a parting
        h = np.maximum(h, np.where(z > 0, bare * 0.55, -1))
        fall = ell(p, (0, -0.030, -0.075), (0.080, 0.150, 0.034)) - 0.010 * lock
        w = p + 0.007 * np.stack([noise(p, (9, 22, 9), 87), 0 * x, noise(p, (9, 22, 9), 88)], 1)
        for i, (a0, a1, low) in enumerate([(62, 40, -0.175), (80, 66, -0.235), (99, 92, -0.150), (118, 116, -0.270), (138, 142, -0.225),
                                           (-58, -46, -0.120), (-77, -61, -0.265), (-96, -88, -0.200), (-116, -112, -0.245), (-140, -146, -0.190)]):
            t0, t1 = np.radians(a0), np.radians(a1)
            top = (0.086 * np.sin(t0), 0.040, 0.098 * np.cos(t0) - 0.012)
            mid = (0.083 * np.sin(t0 * 0.6 + t1 * 0.4), -0.070, 0.088 * np.cos(t0 * 0.6 + t1 * 0.4) - 0.010)
            tip = (0.066 * np.sin(t1), low, 0.074 * np.cos(t1) - 0.022)
            fall = su(fall, su(cap(w, top, mid, 0.0135, 0.0085), cap(w, mid, tip, 0.0085, 0.0018), 0.006), 0.007)
        fall = fall - 0.0016 * noise(p, (330, 14, 330), 89)
        stray = np.maximum(np.abs(x - 0.030 - 0.10 * (0.12 - y) * (0.12 - y) * 6 - 0.006 * np.sin(y * 40)) - 0.0042, np.abs(d) - 0.0040)
        stray = np.maximum(stray, np.maximum(-(z - 0.02), np.abs(y - 0.005) - 0.115))
        hair = np.minimum(np.minimum(h, fall), stray)
        return {'drowned': (d, 0), 'void': (void, 0), 'weed': (hair, 0)}

    def blend(f):
        return np.minimum(np.minimum(su(f['drowned'][0], f['weed'][0], 0.004), f['void'][0]), 9)

    return fields, blend


def other_body(J):
    def fields(P):
        p = P
        m = p.copy()
        m[:, 0] = np.abs(m[:, 0])
        x, y, z = p.T
        ax = m[:, 0]
        chest = ell(p, (0, 1.385, -0.005), (0.152, 0.225, 0.108))
        d = su(chest, ell(p, (0, 1.19, -0.018), (0.092, 0.160, 0.066)), 0.075)
        d = su(d, ell(p, (0, 1.020, -0.008), (0.128, 0.082, 0.080)), 0.06)
        d = sd(d, ell(p, (0, 1.165, 0.092), (0.100, 0.088, 0.052)), 0.06)  # nothing in the belly
        d = su(d, cap(m, (0.055, 1.085, 0.062), (0.118, 1.070, 0.020), 0.013, 0.016), 0.024)  # hips
        d = su(d, cap(m, (0.012, 1.548, 0.062), (0.175, 1.560, -0.004), 0.0105, 0.012), 0.016)  # collarbones
        d = su(d, cap(p, (0, 1.56, -0.012), (0, 1.66, -0.004), 0.052, 0.048), 0.05)
        d = su(d, cap(m, (0.020, 1.60, -0.02), (0.185, 1.548, -0.012), 0.032, 0.034), 0.04)
        d = su(d, ell(m, (0.085, 1.435, -0.088), (0.048, 0.080, 0.020), rot('z', 14)), 0.02)  # shoulder blades
        for k in range(17):
            yy = 1.03 + k * 0.034
            zz = -0.070 - 0.040 * np.exp(-((yy - 1.38) / 0.13) ** 2)
            d = su(d, ell(p, (0, yy, zz), (0.010, 0.0105, 0.014)), 0.012)
        # ribs: each one runs down and forward from the spine
        slope = y + 0.42 * z - 0.05 * ax
        rib = 0.5 + 0.5 * np.cos((slope - 1.30) * 2 * np.pi / 0.047)
        where = ss(1.17, 1.23, y) * ss(1.545, 1.49, y) * ss(0.012, 0.035, ax)
        d = d + 0.0085 * (0.55 - rib) * where
        d = sd(d, cap(p, (0, 1.27, 0.112), (0, 1.50, 0.092), 0.007), 0.016)
        arms = np.full(len(p), 9.0, F)
        for s in ('L', 'R'):
            S, E, W = J['shoulder' + s], J['elbow' + s], J['wrist' + s]
            a = su(cap(P, S, E, 0.036, 0.025), cap(P, E, W, 0.027, 0.0185), 0.012)
            a = su(a, ell(P, S + V(0, 0.005, 0), (0.044, 0.046, 0.044)), 0.03)
            a = su(a, ell(P, S * 0.62 + E * 0.38, (0.031, 0.095, 0.031)), 0.03)
            a = su(a, ell(P, E, (0.031, 0.031, 0.033)), 0.014)
            a = su(a, cap(P, E * 0.85 + W * 0.15 + V(0, 0, 0.008), W, 0.017, 0.011), 0.010)
            arms = np.minimum(arms, a)
        d = su(d, arms, 0.028)
        legs = np.full(len(p), 9.0, F)
        for sg in (1, -1):
            h, k, a = V(sg * 0.082, 1.0, -0.005), V(sg * 0.102, 0.525, 0.030), V(sg * 0.080, 0.075, -0.015)
            g = su(cap(P, h, k, 0.062, 0.037), cap(P, k, a, 0.034, 0.025), 0.02)
            g = su(g, ell(P, k + V(0, 0.005, 0.010), (0.041, 0.046, 0.040)), 0.018)
            g = su(g, ell(P, k * 0.72 + a * 0.28 + V(0, 0, -0.018), (0.034, 0.10, 0.034)), 0.03)
            foot = cap(P, a + V(0, -0.035, -0.022), a + V(sg * 0.014, -0.052, 0.120), 0.028, 0.021)
            foot = su(foot, ell(P, a + V(sg * 0.012, -0.056, 0.125), (0.038, 0.017, 0.040)), 0.02)
            for t in range(5):
                o = V(sg * (0.040 - t * 0.0135), -0.061, 0.155 + 0.007 * t)
                foot = su(foot, cap(P, a + o, a + o + V(0, -0.002, 0.028), 0.0072, 0.0060), 0.005)
            legs = np.minimum(legs, su(g, foot, 0.02))
        d = su(d, legs, 0.035)
        d = d - 0.0016 * fbm(p, 42, 90) - 0.0006 * fbm(p, 150, 91)
        # What the sea has left of a keeper's coat and trousers
        rot_ = fbm(p, (9, 4, 9), 92) + 0.45 * fbm(p, (30, 14, 30), 93)
        fold = np.sin(np.arctan2(ax - 0.09, z + 0.01) * 5 + y * 9 + 4 * fbm(p, (6, 3, 6), 97))
        hung = 0.0135 + 0.0065 * fold * ss(1.62, 1.3, y) + 0.0065 * fbm(p, (22, 5, 22), 94)
        coat = np.where(y > 0.95, 1, 0) * (ax > 0.052 + 0.35 * np.maximum(1.50 - y, 0) * (z > 0) * 0.42)
        gone = np.where(coat > 0, rot_ - 0.44 + 1.1 * ss(1.02, 0.80, y) * (ax > 0.17) + 0.8 * ss(1.18, 1.02, y) * (ax < 0.17), 1)
        slacks = (y < 1.07) & (ax < 0.185)
        gone = np.where(slacks, np.minimum(gone, rot_ - 0.50 + 2.0 * ss(0.42, 0.17, y)), gone)
        rag = np.maximum(d - hung, gone * 0.018)
        rag = np.maximum(rag, -(d - hung + 0.0105))
        return {'drowned': (d, 0), 'rag': (rag, 0)}

    return fields, lambda f: np.minimum(f['drowned'][0], f['rag'][0])


def other_hand(W, sg):
    """Fingers half as long again as they should be."""

    def fields(P):
        p = (P - W) * V(sg, 1, 1)
        d = su(cap(p, (0, 0.03, -0.004), (0, -0.01, 0), 0.0185, 0.017), ell(p, (0.002, -0.052, 0.004), (0.0135, 0.052, 0.034)), 0.016)
        for i, z0 in enumerate((0.031, 0.011, -0.010, -0.029)):
            n = (0.96, 1.06, 1.0, 0.84)[i]
            a = V(0.002, -0.088 + abs(i - 1.2) * 0.005, z0)
            b = a + V(0.012, -0.068 * n, z0 * 0.10)
            c = b + V(-0.002, -0.055 * n, z0 * 0.06)
            e = c + V(-0.014, -0.040 * n, 0)
            f = su(su(cap(p, a, b, 0.0088, 0.0068), cap(p, b, c, 0.0070, 0.0056), 0.002), cap(p, c, e, 0.0058, 0.0030), 0.002)
            for q, k in ((a, 0.0106), (b, 0.0086), (c, 0.0070)):
                f = su(f, ell(p, q, (k, k, k)), 0.004)
            d = su(d, f, 0.006)
            d = su(d, cap(p, (0.010, -0.015, z0 * 0.35), a + V(0.006, 0.006, 0), 0.0030, 0.0036), 0.005)
        t = [V(0.0, -0.025, 0.024), V(-0.012, -0.066, 0.047), V(-0.016, -0.108, 0.052), V(-0.020, -0.140, 0.047)]
        d = su(d, su(su(cap(p, t[0], t[1], 0.0125, 0.0085), cap(p, t[1], t[2], 0.0085, 0.0066), 0.003), cap(p, t[2], t[3], 0.0064, 0.0034), 0.003), 0.010)
        return {'drowned': (d - 0.0008 * fbm(p, 120, 95), 0)}

    return fields, lambda f: f['drowned'][0]


def other():
    J = other_joints()
    H = J['head']
    f, b = other_head(H)
    parts = [Part('head', H - V(0.125, 0.41, 0.150), H + V(0.125, 0.19, 0.150), 0.0019, f, b, 3400)]
    f, b = other_body(J)
    parts.append(Part('body', V(-0.33, -0.005, -0.16), V(0.33, 1.68, 0.22), 0.0030, f, b, 5200))
    for s, sg in (('L', 1), ('R', -1)):
        W = J['wrist' + s]
        f, b = other_hand(W, sg)
        parts.append(Part('hand' + s, W + V(-0.055, -0.285, -0.055), W + V(0.055, 0.050, 0.085), 0.0014, f, b, 900))
    return J, parts


def other_weights(part, p, J):
    if part.name == 'head':
        n = ss(-0.10, -0.33, p[:, 1] - J['head'][1])
        return {'head': 1 - n, 'hips': n}
    if part.name.startswith('hand'):
        return {'upperArm' + part.name[-1]: np.ones(len(p), F)}
    out, left = {}, np.ones(len(p), F)
    for s, sg in (('L', 1), ('R', -1)):
        S, E, W = J['shoulder' + s], J['elbow' + s], J['wrist' + s]
        arm = np.minimum(cap(p, S, E, 0.036, 0.025), cap(p, E, W, 0.027, 0.0185))
        w = ss(0.05, 0.02, arm) * ss(0.150, 0.200, p[:, 0] * sg) * (p[:, 1] < S[1] + 0.08)
        out['upperArm' + s] = w
        left = left - w
    out['hips'] = left
    return out


def martin(pose):
    if pose == 'hand':
        return keepers_hand()
    if pose == 'other':
        return other()
    seated = pose == 'row'
    J = joints(pose)
    H = J['head']
    parts = []
    f, b = head_fields(H)
    parts.append(Part('head', H - V(0.105, 0.20, 0.13), H + V(0.105, 0.10, 0.135), 0.0016, f, b, 3000))
    f, b = cap_fields(H)
    parts.append(Part('cap', H + V(-0.13, 0.005, -0.155), H + V(0.13, 0.155, 0.155), 0.0020, f, b, 1300))
    f, b = coat_fields(J, seated)
    top = J['hip'][1] + 0.72
    lo, hi = V(-0.50, J['hip'][1] - (0.13 if seated else 0.46), -0.25), V(0.50, top, 0.50 if seated else 0.27)
    parts.append(Part('coat', lo, hi, 0.0042, f, b, 4200))
    for s in ('L', 'R'):
        W = J['wrist' + s]
        f, b = hand_fields(W, *J['hand' + s])
        c = W + J['hand' + s][0] * 0.04 + J['hand' + s][1] * 0.02
        parts.append(Part('hand' + s, c - 0.105, c + 0.105, 0.0018, f, b, 1000))
    f, b = leg_fields(J, seated)
    lo, hi = V(-0.28, -0.005, -0.22), V(0.28, J['hip'][1] + (0.20 if seated else 0.0), 0.80 if seated else 0.26)
    parts.append(Part('legs', lo, hi, 0.0042, f, b, 2600 if seated else 1700))
    return J, parts


def colour(part, p, H):
    """sRGB and roughness at each point, with the wear that forty years of the same coat gives them."""
    names, i = part.stuff(p)
    col = np.array([STUFF[n][0] for n in names], F)[i]
    rough = np.array([STUFF[n][1] for n in names], F)[i]
    of = lambda n: (i == names.index(n)) if n in names else np.zeros(len(p), bool)
    col = col * (1 + 0.16 * fbm(p, (13, 13, 13), 71)[:, None])
    q = p - H
    m = np.abs(q[:, 0])
    if part.name == 'head':
        sk = of('skin')
        flush = np.exp(-(((m - 0.042) / 0.018) ** 2 + ((q[:, 1] + 0.014) / 0.016) ** 2)) + 1.2 * np.exp(-((m / 0.013) ** 2 + ((q[:, 1] + 0.020) / 0.012) ** 2)) * (q[:, 2] > 0.09)
        shade = np.exp(-(((m - 0.031) / 0.017) ** 2 + ((q[:, 1] - 0.004) / 0.014) ** 2)) * (q[:, 2] > 0.04)
        col[sk] *= (1 + flush[:, None] * np.array([0.03, -0.10, -0.10], F) - shade[:, None] * np.array([0.30, 0.36, 0.34], F))[sk]
        spots = ss(0.42, 0.7, noise(p, 150, 72))
        col[sk] *= (1 - 0.10 * spots)[sk][:, None]
        be = of('beard')
        strand = noise(p * np.array([1, 0.09, 1], F), 520, 73)
        old = ss(-0.03, -0.10, q[:, 1])  # yellowed at the mouth, white at the end
        col[be] *= (0.86 + 0.24 * strand + 0.18 * old)[be][:, None]
        pipe = np.exp(-((m / 0.022) ** 2 + ((q[:, 1] + 0.046) / 0.014) ** 2))
        col[be] *= (1 - pipe[:, None] * np.array([0.10, 0.22, 0.42], F))[be]
    oil = of('oilskin')
    if oil.any():
        worn = ss(0.15, 0.75, fbm(p, (4, 5, 4), 74))
        col[oil] *= (0.90 + 0.30 * worn)[oil][:, None]
        rough[oil] = np.clip(rough + 0.16 * worn + 0.10 * noise(p, 60, 75), 0.42, 1)[oil]
        salt = ss(0.42, 0.75, fbm(p, (16, 9, 16), 76)) * ss(0.9, 0.55, p[:, 1])
        col[oil] = (col + salt[:, None] * 0.10)[oil]
    bo = of('boot')
    if bo.any():
        mud = ss(0.14, 0.02, p[:, 1]) * (0.6 + 0.6 * noise(p, 40, 77))
        col[bo] = (col * (1 - 0.4 * mud[:, None]) + mud[:, None] * np.array([0.06, 0.055, 0.05], F))[bo]
        rough[bo] = np.clip(rough + 0.3 * mud, 0, 1)[bo]
    dr = of('drowned')
    if dr.any():
        blotch = fbm(p, (9, 7, 9), 101)
        vein = np.exp(-(np.abs(fbm(p, (21, 13, 21), 102)) / 0.045) ** 2) * ss(-0.1, 0.5, blotch)
        cold = ss(0.80, 0.52, p[:, 1]) * (np.abs(p[:, 0]) > 0.17) + ss(0.25, 0.05, p[:, 1])
        shade = 1 - 0.22 * ss(0.0, 0.8, blotch)[:, None] * np.array([1.0, 0.6, 0.55], F)
        shade = shade * (1 - 0.42 * vein[:, None] * np.array([1.0, 0.75, 0.55], F)) * (1 - 0.72 * cold[:, None])
        if part.name == 'head':
            pits = np.exp(-(((m - 0.044) / 0.026) ** 2 + ((q[:, 1] - 0.028) / 0.032) ** 2)) + np.exp(-((m / 0.032) ** 2 + ((q[:, 1] + 0.106) / 0.066) ** 2))
            shade = shade * (1 - 0.62 * np.clip(pits, 0, 1) * (q[:, 2] > 0.02))[:, None]
        col[dr] *= shade[dr]
    for k in ('wool', 'scarf', 'cap', 'trouser', 'navy'):
        w = of(k)
        if w.any():
            col[w] *= (1 + 0.22 * noise(p, 330, 78))[w][:, None]
    return np.clip(col, 0.01, 1), rough


def weights(part, p, J, seated):
    """How much each bone moves each vertex."""
    if 'kneeL' not in J:
        return other_weights(part, p, J)
    W = {}
    y = p[:, 1] - J['hip'][1]

    def put(b, w):
        W[b] = W.get(b, 0) + w

    def trunk(w):
        a, b = ss(0.02, 0.20, y), ss(0.22, 0.42, y)
        put('hips', w * (1 - a))
        put('spine', w * a * (1 - b))
        put('chest', w * a * b)

    one = np.ones(len(p), F)
    if part.name in ('head', 'cap'):
        n = ss(-0.075, -0.145, p[:, 1] - J['head'][1]) * (part.name == 'head') * ss(0.045, 0.015, p[:, 2] - J['head'][2])
        put('head', one - n)
        put('chest', n)
    elif part.name.startswith('hand'):
        put(part.name, one)
    elif part.name == 'coat':
        left = one.copy()
        for s in ('L', 'R'):
            S, E, Wr = J['shoulder' + s], J['elbow' + s], J['wrist' + s]
            ax = unit(E - S)
            arm = np.minimum(cap(p, S, E, 0.071, 0.061), cap(p, E, Wr, 0.061, 0.05))
            q = p - V(0, J['hip'][1] - 0.92, 0)
            t = np.abs(q[:, 0]) - np.interp(q[:, 1], [0.9, 1.1, 1.3, 1.42, 1.5], [0.19, 0.185, 0.195, 0.17, 0.12])
            near = ss(0.05, 0.0, arm)
            w = near * np.clip(ss(-0.045, 0.055, t) + ss(0.10, 0.2, p[:, 2] - 0.0) * seated * ss(0.02, -0.01, arm), 0, 1)
            w = w * ss(-0.075, 0.075, (p - S) @ ax) * (p[:, 0] * (1 if s == 'L' else -1) > 0)
            far = ss(-0.06, 0.06, (p - E) @ unit(unit(E - S) + unit(Wr - E)))
            put('upperArm' + s, w * (1 - far))
            put('foreArm' + s, w * far)
            left = left - w
        skirt = ss(0.0, -0.36, y) * 0.62 * (not seated)
        side = ss(-0.09, 0.09, p[:, 0])
        put('thighL', left * skirt * side)
        put('thighR', left * skirt * (1 - side))
        trunk(left * (1 - skirt))
    elif seated:
        up = ss(0.06, 0.18, y)
        put('hips', one - up)
        put('spine', up)
    else:
        side = (p[:, 0] > 0).astype(F)
        for s, w in (('L', side), ('R', 1 - side)):
            K = J['knee' + s]
            low = ss(0.05, -0.05, p[:, 1] - K[1])
            put('thigh' + s, w * (1 - low))
            put('shin' + s, w * low)
    return W


BONES = {
    'hips': (None, 'hip'), 'spine': ('hips', 0.10), 'chest': ('spine', 0.32), 'head': ('chest', 'neck'),
    'upperArmL': ('chest', 'shoulderL'), 'foreArmL': ('upperArmL', 'elbowL'), 'handL': ('foreArmL', 'wristL'),
    'upperArmR': ('chest', 'shoulderR'), 'foreArmR': ('upperArmR', 'elbowR'), 'handR': ('foreArmR', 'wristR'),
    'thighL': ('hips', 'hipL'), 'shinL': ('thighL', 'kneeL'), 'thighR': ('hips', 'hipR'), 'shinR': ('thighR', 'kneeR'),
}


def bone_at(name, J):
    at = BONES[name][1]
    if at == 'neck':
        return J['head'] + V(0, -0.085, -0.022)
    return J['hip'] + V(0, at, 0) if isinstance(at, float) else J[at]

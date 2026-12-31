"""Builds the inside of the light: the lamp room and its great lens, the works, and the keeper's room, into
public/assets/models/rooms.glb.  python build.py <out dir>

The same tools as the store (tools/store/build.py), in the same space: the tower's own, metres, y up. Every piece is
set into or stands clear of what is behind it; no two share a plane. Named room_stuff; see src/game/fittings.ts.
The colour of a vertex is how light the thing is, already darkened where a corner keeps the light out.
"""
import os
import sys

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
code = open(os.path.join(here, '..', 'store', 'build.py')).read()
__file__ = os.path.join(here, '..', 'store', 'build.py')
exec(compile(code.split('# ---- the plan')[0], 'store', 'exec'))
light = code.split('# ------------------------------------------------------------------ the light nobody brought')[1]
exec(compile(light.split('rays = int')[0], 'light', 'exec'))
rng = np.random.default_rng(1899)

T = 17.4
carved = hexa


def hexa(key, p, tone=.7, c=.008, wet=0.0, along=1, uvs=1.0):
    """What is too small for its arrises to be seen has none."""
    if c > .0045:
        return carved(key, p, tone, c, wet, along, uvs)
    p = np.asarray(p, float)
    mid, g = p.mean(0), unit(p[4:].mean(0) - p[:4].mean(0))
    v, uv, nn, f = [], [], [], []
    for q, idx in enumerate([(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]):
        cs = p[list(idx)]
        n = unit(np.cross(cs[2] - cs[0], cs[3] - cs[1]))
        n = n if n @ (cs.mean(0) - mid) > 0 else -n
        t = g - n * (g @ n)
        t = unit(t) if np.linalg.norm(t) > .3 else unit(cs[1] - cs[0])
        m = len(v)
        for w in cs:
            v.append(w), nn.append(n), uv.append([w @ np.cross(n, t), w @ t + q * .37])
        f += [(m, m + 1, m + 2), (m, m + 2, m + 3)]
    put(key, v, f, uv, tone, wet, nn, nn)


def P(a, r, y):
    a = np.radians(a)
    return np.array([r * np.sin(a), y, r * np.cos(a)])


def turn(a):
    """What stands facing +z, turned to face outward at this bearing."""
    return rot((0, 1, 0), a)


def wedge(key, a0, a1, r0, r1, y0, y1, tone=.6, c=.006, step=7.5, wet=0.0):
    n = max(1, int(np.ceil((a1 - a0) / step - 1e-6)))
    for k in range(n):
        b0, b1 = a0 + (a1 - a0) * k / n, a0 + (a1 - a0) * (k + 1) / n
        hexa(key, [P(b, r, y) for b in (b0, b1) for r, y in ((r0, y0), (r1, y0), (r1, y1), (r0, y1))], tone, c, wet)


def bolt(key, at, normal, r=.012, tone=.5):
    n = unit(np.asarray(normal, float))
    y = np.array([0, 1, 0.])
    ax = np.cross(y, n)
    R = np.eye(3) if np.linalg.norm(ax) < 1e-6 else rot(ax, np.degrees(np.arccos(np.clip(y @ n, -1, 1))))
    if n[1] < -.999:
        R = rot((1, 0, 0), 180)
    lathe(key, [(r, -.004), (r, r * .35), (r * .55, r * .75), (0.0005, r * .85)], at, tone, 6, R, caps=False)


def fluted(key, prof, at, folds, deep, tone, seg=44, R=None):
    """Cloth gathered into a column: (radius, height) pairs, with folds round it."""
    v, uv, f = [], [], []
    ph = rng.uniform(0, 6)
    for i, (r, h) in enumerate(prof):
        for k in range(seg + 1):
            a = 2 * np.pi * k / seg
            q = r * (1 + deep * np.sin(folds * a + ph + .5 * np.sin(h * 3)) + deep * .4 * np.sin((folds + 3) * a + h * 2))
            v.append([q * np.sin(a), h, q * np.cos(a) * .75])
            uv.append([k / seg * 6.28 * .12, h])
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * (seg + 1) + k, (i + 1) * (seg + 1) + k
            f += [(a, a + 1, b + 1), (a, b + 1, b)]
    v = np.array(v)
    if R is not None:
        v = v @ R.T
    put(key, v + np.asarray(at, float), f, uv, tone, 0, None, v * [1, 0, 1])


def sheet(key, X, Y, Z, tone, up=(0, 1, 0), uvs=1.0):
    """A piece of cloth or a lid of anything, by its grid."""
    n, m = X.shape
    v = np.stack([X, Y, Z], -1).reshape(-1, 3)
    d0 = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.stack([X, Y, Z], -1)[:, m // 2], axis=0), axis=1))])
    d1 = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.stack([X, Y, Z], -1)[n // 2], axis=0), axis=1))])
    uv = np.stack(np.meshgrid(d0, d1, indexing='ij'), -1).reshape(-1, 2) * uvs
    f = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1) for i in range(n - 1) for j in range(m - 1)]
    f += [(i * m + j, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n - 1) for j in range(m - 1)]
    put(key, v, f, uv, tone.ravel() if isinstance(tone, np.ndarray) else tone, 0, None, np.broadcast_to(np.asarray(up, float), v.shape))


def lumps(x, y, seed, scale=6.0):
    r = np.random.default_rng(seed)
    s = 0
    for _ in range(7):
        a, w, p = r.uniform(0, 6.28), scale * r.uniform(.5, 2.2), r.uniform(0, 6.28)
        s = s + np.sin((np.cos(a) * x + np.sin(a) * y) * w + p) / 7
    return s


# ================================================================== the lamp room
L = 'lamp'
# --- underfoot: boards in the middle, iron at the edge where the wet comes in
hoop = 1.62
x = -hoop
while x < hoop:
    w = U(.13, .17)
    e = min(x + w, hoop)
    m = max(abs(x), abs(e))
    if m < hoop - .01:
        z = np.sqrt(hoop ** 2 - m ** 2)
        cut = U(-.6, .6) if z > 1 else None
        for z0, z1 in ([(-z, cut), (cut, z)] if cut is not None else [(-z, z)]):
            block((L, 'wood'), ((x + e) / 2, T - .013, (z0 + z1) / 2), ((e - x) / 2 - .0002, .013 + U(-.0015, .0015), (z1 - z0) / 2), U(.46, .62), along='z', ch=.004)
    x = e
wedge((L, 'iron'), -180, 180, 1.55, 1.747, T - .02, T + .004, .5, .004, 11.25)
for k in range(14):
    a0, a1 = 135 + k * 15, 135 + (k + 1) * 15
    wedge((L, 'iron'), a0 + .12, a1 - .12, 1.752, 2.50, T - .02, T + U(-.002, .001), U(.50, .60), .005, 15)
    for a in (a0 + 2.4, a1 - 2.4):
        for r in (1.86, 2.38):
            bolt((L, 'iron'), P(a, r, T), (0, 1, 0), .022, .60)
    # and round the wall a gutter for the water to go down. Nothing here is finer than the eye can hold still:
    # a grating of thin bars would crawl under every step
    wedge((L, 'iron'), a0 + .10, a1 - .10, 2.505, 2.560, T - .02, T + .002, .50, .005, 15)
    wedge((L, 'iron'), a0, a1, 2.555, 2.80, T - .021, T - .012, .34, .003, 15)

# --- the wall under the glass: iron outside, boards within, painted once
door0, door1 = -90 - 8.47, -90 + 8.47


def shut(a, more=0.0):
    return abs((a + 90 + 180) % 360 - 180) < 8.47 + more


n = 96
for k in range(n):
    a0, a1 = door1 + (360 - 16.94) * k / n, door1 + (360 - 16.94) * (k + 1) / n
    wedge((L, 'wood'), a0 + .004, a1 - .004, 2.826 + U(-.002, .002), 2.853, T + .11, T + .84, U(.66, .82), .004, 9)
wedge((L, 'iron'), door1, door0 + 360, 2.800, 2.86, T - .01, T + .115, .46, .010)
# the kerb covers the edge of the gallery's stone, which would else shine all round the foot of the wall
wedge((L, 'iron'), -180, 180, 2.690, 2.838, T - .03, T + .010, .44, .006, 7.5)
wedge((L, 'wood'), door1, door0 + 360, 2.806, 2.86, T + .815, T + .845, .52, .008)
wedge((L, 'wood'), door1, door0 + 360, 2.770, 2.93, T + .872, T + .908, .56, .012)
wedge((L, 'wood'), door1, door0 + 360, 2.795, 2.90, T + .842, T + .875, .48, .006)
for k in range(15):
    a = door1 + (360 - 16.94) * (k + .5) / 15
    R = turn(a)
    if k % 2 == 0:
        # a ventilator: brass, with a plate that turns over the slots
        F2 = R @ rot((1, 0, 0), -90)
        at = P(a, 2.826, T + .50)
        lathe((L, 'brass'), [(.098, -.004), (.098, .010), (.086, .016), (.080, .010), (.022, .010), (.020, .026), (.001, .030)], at, .62, 20, F2, caps=False)
        for j in range(6):
            b = j * 60
            d = R @ np.array([np.sin(np.radians(b)), np.cos(np.radians(b)), 0])
            q = P(a, 2.814, T + .50) + d * .053
            beam((L, 'dark'), q - d * .020, q + d * .020, .016, .006, .10, .002, up=P(a, 1, 0))
    else:
        for y in (.20, .74):
            block((L, 'wood'), P(a, 2.822, T + y), (.33, .030, .010), .54, R, .006)
        for s in (-1, 1):
            q = P(a, 2.822, T + .47) + R @ np.array([s * .30, 0, 0])
            block((L, 'wood'), q, (.030, .241, .010), .54, R, .006, along='y')

# --- what holds the glass
for k in range(16):
    a = -180 + k * 22.5
    if shut(a, 1):
        continue
    R = turn(a)
    block((L, 'iron'), P(a, 2.905, T + 2.055), (.021, 1.155, .052), .44, R, .008, along='y')
    block((L, 'iron'), P(a, 2.862, T + 2.055), (.034, 1.150, .010), .50, R, .006, along='y')
    for y in (1.0, 2.05, 3.05):
        for s in (-1, 1):
            bolt((L, 'iron'), P(a, 2.853, T + y + s * .05), -P(a, 1, 0), .010, .5)
    # a foot where it meets the wall
    block((L, 'iron'), P(a, 2.868, T + .945), (.055, .036, .020), .46, R, .008)
    # and the lights over the middle bar are half the width
    b = a + 11.25
    if not shut(b, 1):
        block((L, 'iron'), P(b, 2.900, T + 2.63), (.012, .575, .030), .44, turn(b), .005, along='y')
for y, h, r0 in ((2.05, .026, 2.845), (3.20, .050, 2.825)):
    wedge((L, 'iron'), -180, 180, r0, 2.955, T + y - h, T + y + h, .46, .008)
wedge((L, 'iron'), door1, door0 + 360, 2.93, 2.965, T + .86, T + .95, .44, .008)
for e in (door0, door1):
    block((L, 'iron'), P(e, 2.90, T + 1.02), (.036, 1.02, .062), .44, turn(e), .010, along='y')
wedge((L, 'iron'), door0, door1, 2.84, 2.96, T - .01, T + .030, .52, .008, 9)
# the gallery door, hooked back flat against the outside
hinge = door0 - 1
for k in range(3):
    a0, a1 = hinge - 5.2 * (k + 1), hinge - 5.2 * k
    wedge((L, 'iron'), a0 + .08, a1 - .08, 3.035, 3.062, T + .06, T + 1.98, .50, .006, 6)
for y in (.10, .62, 1.16, 1.90):
    wedge((L, 'iron'), hinge - 15.7, hinge + .1, 3.022, 3.076, T + y, T + y + .06, .44, .007)
for y in (.35, 1.70):
    lathe((L, 'iron'), [(.018, -.07), (.018, .07)], P(hinge + .6, 3.02, T + y), .5, 8)

# --- overhead: ribs to a ring, and the funnel that takes the smoke
for k in range(16):
    a = k * 22.5
    pts = [P(a, r, T + y) for r, y in ((2.90, 3.24), (2.30, 3.62), (1.55, 3.95), (.80, 4.17), (.34, 4.24))]
    for p, q in zip(pts, pts[1:]):
        beam((L, 'dark'), p + [0, .022, 0], q + [0, .022, 0], .036, .066, .09, 0)  # let into the lining: an edge above it would catch the sky
lathe((L, 'dome'), [(2.93, 3.225), (2.62, 3.50), (2.32, 3.67), (1.95, 3.83), (1.56, 3.995), (1.2, 4.11), (.81, 4.215), (.5, 4.27), (.15, 4.30)][::-1], (0, T, 0), .50, 32, turn(5), caps=False)
wedge((L, 'dark'), -180, 180, 1.50, 1.60, T + 3.925, T + 4.035, .08, 0, 22.5)
lathe((L, 'iron'), [(.46, 3.10), (.47, 3.13), (.44, 3.15), (.36, 3.32), (.20, 3.58), (.17, 3.66), (.17, 4.29)], (0, T, 0), .46, 24, caps=False)
lathe((L, 'dark'), [(.445, 3.128), (.35, 3.32), (.19, 3.58)][::-1], (0, T, 0), .10, 24, caps=False)
# a rail for the curtains: by day the lens would set fire to the island
tube((L, 'brass'), [P(a, 2.735, T + 3.06) for a in np.arange(0, 360, 7.5)], .009, .55, 6, close=True)
for k in range(16):
    beam((L, 'iron'), P(k * 22.5, 2.735, T + 3.06), P(k * 22.5, 2.85, T + 3.10), .010, .014, .45, .002)
for a in (67.5, 112.5, 157.5, 202.5, 247.5, -67.5):
    fluted((L, 'linen'), [(.105, 3.055), (.100, 2.9), (.085, 2.5), (.050, 2.06), (.046, 2.02), (.060, 1.95), (.095, 1.70), (.105, 1.35), (.108, .96)][::-1], P(a, 2.725, T), 7, .20, .74, R=turn(a))
    lathe((L, 'rope'), [(.052, 2.005), (.060, 2.02), (.060, 2.05), (.052, 2.065)], P(a, 2.725, T), .42, 12, turn(a) @ np.diag([1, 1, .8]), caps=False)
    for j in range(5):
        lathe((L, 'brass'), [(.012, -.006), (.016, 0), (.012, .006)], P(a + (j - 2) * .9, 2.735, T + 3.06), .6, 8, caps=False)

# --- the pillar the lens turns on
lathe((L, 'iron'), [(.515, 0), (.515, .045), (.490, .065), (.470, .10), (.415, .15), (.395, .20), (.385, .24)], (0, T, 0), .46, 32, caps=False)
lathe((L, 'iron'), [(.372, .22), (.350, .50), (.360, .74)], (0, T, 0), .50, 32, groove=.018, caps=False, uvs=1)
lathe((L, 'iron'), [(.380, .72), (.405, .745), (.405, .770), (.385, .785), (.47, .84), (.60, .872), (.655, .880), (.655, .905), (.60, .915), (.40, .918)], (0, T, 0), .47, 32, caps=False)
for k in range(12):
    bolt((L, 'iron'), P(k * 30, .488, T + .062), (0, 1, 0), .016, .5)
    R = turn(k * 30) @ rot((1, 0, 0), 90)
    lathe((L, 'brass'), [(.027, -.030), (.032, -.024), (.032, .024), (.027, .030)], P(k * 30, .60, T + .946), .58, 10, R)
tube((L, 'iron'), [P(a, .545, T + .946) for a in np.arange(0, 360, 12)], .008, .5, 5, close=True)
tube((L, 'iron'), [P(a, .652, T + .946) for a in np.arange(0, 360, 12)], .008, .5, 5, close=True)
# a maker's plate, and the little door to see the bearing by
R = turn(-60)
block((L, 'brass'), P(-60, .366, T + .60), (.085, .045, .008), .62, R, .004)
for s in (-1, 1):
    bolt((L, 'brass'), P(-60, .374, T + .60) + R @ np.array([s * .07, 0, 0]), P(-60, 1, 0), .007, .5)
# the shaft from the works, and the pipe from the tank
c, w = np.array([-1.13, T, .65]), np.array([1.13, T, .65])
tube((L, 'iron'), [c + [.22, .60, -.05], c + [.60, .60, -.30], np.array([-.36, T + .60, .20])], .016, .5, 8)
for p in (c + [.27, .60, -.08], np.array([-.40, T + .60, .23])):
    lathe((L, 'brass'), [(.030, -.03), (.042, -.02), (.042, .02), (.030, .03)], p, .55, 12, rot((0, 1, 0), 124) @ rot((1, 0, 0), 90))
tube((L, 'brass'), [w + [-.02, .84, .04], w + [-.02, .30, .04], w + [-.06, .24, .02], np.array([.55, T + .24, .32]), np.array([.36, T + .26, .21])], .011, .55, 8)

# --- the works: an iron frame with the train going round behind glass
C = 'lamp'
for sx in (-1, 1):
    for sz in (-1, 1):
        block((C, 'iron'), c + [sx * .222, .555, sz * .182], (.026, .495, .026), .45, None, .007, along='y')
block((C, 'iron'), c + [0, .035, 0], (.265, .035, .225), .44, None, .012)
block((C, 'iron'), c + [0, .085, 0], (.250, .016, .210), .48, None, .008)
block((C, 'wood'), c + [0, 1.034, 0], (.268, .016, .228), .50, None, .008)
block((C, 'iron'), c + [0, 1.005, 0], (.252, .014, .212), .46, None, .005)
block((C, 'dark'), c + [0, .30, 0], (.200, .20, .160), .16, None, .004)
for R, h, o in ((np.eye(3), .197, .186), (turn(180), .197, .186), (turn(90), .157, .226), (turn(-90), .157, .226)):
    for i in (-1, 1):
        block((C, 'wood'), c + R @ np.array([i * h / 2, .315, o]), (h / 2 - .003, .205, .008), U(.40, .5), R, .006, along='y')
    block((C, 'iron'), c + R @ np.array([0, .535, o + .002]), (h, .016, .014), .46, R, .005)
block((C, 'dark'), c + [0, .77, -.175], (.20, .225, .006), .14)
block((C, 'dark'), c + [0, .77, .07], (.196, .215, .004), .12)
# the face of it, cut away so that he can see it go
for i in (-1, 1):
    block((C, 'brass'), c + [i * .188, .78, .205], (.018, .212, .010), .60, None, .004, along='y')
    block((C, 'brass'), c + [0, .78 + i * .194, .205], (.170, .018, .010), .60, None, .004)
beam((C, 'brass'), c + [-.17, .78, .203], c + [.17, .78, .203], .010, .034, .60, .003)
beam((C, 'brass'), c + [0, .59, .201], c + [0, .97, .201], .034, .010, .60, .003, up=(1, 0, 0))


def gear(key, at, r, teeth, thick=.018, tone=.56, spokes=5, R=None):
    R = np.eye(3) if R is None else R
    A2 = R @ rot((1, 0, 0), 90)
    lathe(key, [(r * .82, -thick / 2), (r * .97, -thick / 2), (r * .97, thick / 2), (r * .82, thick / 2), (r * .82, -thick / 2)], at, tone, 28, A2, caps=False)
    lathe(key, [(r * .2, -thick * .8), (r * .2, thick * .8)], at, tone, 10, A2)
    for k in range(spokes):
        a = 2 * np.pi * k / spokes + .3
        d = R @ np.array([np.sin(a), np.cos(a), 0])
        beam(key, at + d * r * .15, at + d * r * .86, r * .12, thick * .7, tone, .001, up=R @ np.array([0, 0, 1.]))
    for k in range(teeth):
        a = 2 * np.pi * k / teeth
        d = R @ np.array([np.sin(a), np.cos(a), 0])
        beam(key, at + d * r * .95, at + d * r * 1.05, r * 2.6 / teeth, thick * .9, tone, .0015, up=R @ np.array([0, 0, 1.]))


gear((C, 'brass'), c + [-.095, .855, .150], .095, 26)
gear((C, 'brass'), c + [.090, .850, .165], .070, 20)
gear((C, 'brass'), c + [.060, .665, .150], .105, 28)
gear((C, 'brass'), c + [-.105, .670, .168], .062, 18, spokes=4)
# the case the weight falls in
for y in (.10, .98):
    block((C, 'iron'), c + [.285, y, .12], (.055, .012, .055), .46, None, .004)
for sz in (-1, 1):
    block((C, 'iron'), c + [.332, .54, .12 + sz * .047], (.006, .44, .006), .46, None, .002, along='y')

# --- the lamp's own tank stands on this
lathe((L, 'iron'), [(.115, .0), (.115, .018), (.060, .040), (.032, .085), (.026, .16), (.034, .20), (.026, .24), (.024, .70), (.036, .74), (.070, .80), (.130, .832)], w, .48, 16)
for k in range(3):
    a = 60 + k * 120
    tube((L, 'iron'), [w + P(a, .03, .16) , w + P(a, .11, .10), w + P(a, .185, .045), w + P(a, .215, .012)], np.array([.018, .017, .015, .020]), .48, 7)
block((L, 'wood'), w + [0, .853, 0], (.240, .0215, .190), .50, None, .008)
for s in (-1, 1):
    block((L, 'brass'), w + [0, .884, s * .184], (.236, .009, .004), .58, None, .002)
    block((L, 'brass'), w + [s * .234, .884, 0], (.004, .009, .180), .58, None, .002, along='z')
g = w + [0, 0, .04]
lathe((L, 'brass'), [(.122, .876), (.122, .890), (.115, .896), (.114, 1.165), (.122, 1.172), (.122, 1.184), (.105, 1.196), (.060, 1.214), (.024, 1.220), (.020, 1.236), (.030, 1.246), (.078, 1.288), (.082, 1.290)], g, .60, 24, caps=False)
lathe((L, 'dark'), [(.076, 1.286), (.020, 1.238)][::-1], g, .1, 18, caps=False)
for y in (.96, 1.09):
    lathe((L, 'brass'), [(.115, y - .008), (.119, y), (.115, y + .008)], g, .54, 24, caps=False)

# --- a locker round the back, under the glass
for k in range(6):
    a0, a1 = 158 + k * 7.6, 158 + (k + 1) * 7.6
    wedge((L, 'wood'), a0, a1, 2.415, 2.812, T + .500, T + .535, .52 + U(-.05, .05), .006, 8)
    wedge((L, 'dark'), a0, a1, 2.475, 2.800, T + .02, T + .495, .16, .002, 8)
    for j in range(3):
        b0, b1 = a0 + j * 2.533, a0 + (j + 1) * 2.533
        wedge((L, 'wood'), b0 + .05, b1 - .05, 2.448, 2.470, T + .075, T + .470, U(.42, .54), .005, 8)
    if k % 2 == 0:
        q = P(a0 + 7.6, 2.438, T + .30)
        for s in (-1, 1):
            lathe((L, 'brass'), [(.014, 0), (.010, .012), (.016, .022), (.001, .028)], q + turn(a0) @ np.array([s * .06, 0, 0]), .6, 10, turn(a0 + 7.6 + 180) @ rot((1, 0, 0), 90), caps=False)
wedge((L, 'wood'), 158, 203.6, 2.440, 2.475, T + .004, T + .078, .42, .006, 7.6)
wedge((L, 'wood'), 158, 203.6, 2.440, 2.475, T + .468, T + .500, .44, .006, 7.6)
for a in (158, 203.6):
    block((L, 'wood'), P(a, 2.625, T + .25), (.012, .25, .185), .46, turn(a), .005, along='y')
# spare glasses for the burner, standing in a rack on it
rack = P(164, 2.62, T + .535)
R = turn(164)
block((L, 'wood'), rack + [0, .012, 0], (.20, .012, .06), .44, R, .004)
for j in range(4):
    q = rack + R @ np.array([(j - 1.5) * .095, .024, 0])
    lathe((L, 'chimney'), [(.030, 0), (.030, .05), (.040, .085), (.030, .13), (.024, .24)], q, .8, 14, caps=False)

# ================================================================== the lens, about its own foot (0, T + .98, 0), looking along z
O = 'optic'
lathe((O, 'brass'), [(.70, .012), (.755, .016), (.768, .035), (.755, .055), (.735, .070), (.735, .100), (.752, .118), (.735, .136), (.55, .140), (.20, .142)], (0, 0, 0), .58, 48, caps=False)
for k in range(48):
    a = k * 7.5
    block((O, 'brass'), P(a, .772, .036), (.022, .015, .012), .56, turn(a), .002)
H = .925
RHO = .745


def prism(key, r0, r1, side, tone, seg=52):
    """One ring of glass: it bulges, then steps back to where the next one starts."""
    z = lambda r: np.sqrt(max(0, RHO ** 2 - (r * .92) ** 2))
    a, b = z(r0), z(r1)
    if r0 < 1e-3:
        pr = [(.0005, a + .045), (r1 * .35, a + .041), (r1 * .7, a + .026), (r1, b + .004), (r1, b - .022)]
    else:
        w = r1 - r0
        pr = [(r0, a - .024), (r0, a + .034), (r0 + w * .25, a + .031), (r0 + w * .65, (a * .4 + b * .6) + .018), (r1, b + .003), (r1, b - .024)]
    R = rot((1, 0, 0), 90) if side > 0 else rot((1, 0, 0), -90)
    lathe(key, pr[::-1], (0, H, 0), tone, seg, R @ np.eye(3), caps=False)


rings = [0, .170, .262, .346, .426, .504, .579]
for side in (1, -1):
    for r0, r1 in zip(rings, rings[1:]):
        prism((O, 'glass'), r0 + (.004 if r0 else 0), r1, side, U(.62, .80))
    zz = lambda r: side * (np.sqrt(RHO ** 2 - (r * .92) ** 2))
    for r, t in ((.170, .007), (.586, .014)):
        tube((O, 'brass'), [(r * np.cos(a), H + r * np.sin(a), zz(r) - side * .012) for a in np.linspace(0, 2 * np.pi, 48, endpoint=False)], t, .56, 6, close=True)
    for q in range(4):
        b = np.radians(q * 90 + 45)
        path = [(r * np.cos(b), H + r * np.sin(b), zz(r) - side * .026) for r in (.17, .31, .45, .585)]
        for p, q2 in zip(path, path[1:]):
            beam((O, 'brass'), p, q2, .016, .016, .54, .002, up=(0, 0, 1))
# belts of prisms above and below, all the way round
for y0, y1 in ((.150, .195), (.200, .245), (1.590, 1.545), (1.545, 1.500)):
    r = .655 if y0 in (.150, 1.590) else .690
    for s0, s1 in ((-52, 52), (128, 232)):
        d = [(r, y0), (r + .030, (y0 + y1) / 2 + (y1 - y0) * .3), (r - .004, y1), (r - .03, (y0 + y1) / 2)]
        for k in range(8):
            b0, b1 = s0 + (s1 - s0) * k / 8, s0 + (s1 - s0) * (k + 1) / 8
            hexa((O, 'glass'), [P(b, rr, yy) for b in (b0, b1) for rr, yy in d], U(.6, .75), .002)
for y, r in ((.262, .700), (1.484, .700), (1.604, .670)):
    tube((O, 'brass'), [P(a, r, y) for a in np.arange(0, 360, 8)], .012, .56, 6, close=True)
for a in (56, 124, 236, 304):
    tube((O, 'brass'), [P(a, .690, .13), P(a, .706, .26), P(a, .708, .90), P(a, .706, 1.48), P(a, .665, 1.61)], .015, .58, 8)
    for y in (.262, 1.484):
        lathe((O, 'brass'), [(.018, -.02), (.026, -.012), (.026, .012), (.018, .02)], P(a, .705, y), .6, 10)
    beam((O, 'brass'), P(a, .67, 1.605), P(a, .16, 1.70), .020, .012, .54, .003)
lathe((O, 'iron'), [(.30, 1.690), (.315, 1.70), (.30, 1.715), (.21, 1.80), (.135, 1.90), (.115, 1.96), (.115, 2.06), (.150, 2.075), (.150, 2.085)], (0, 0, 0), .42, 24, caps=False)
lathe((O, 'dark'), [(.295, 1.698), (.20, 1.80), (.12, 1.90)][::-1], (0, 0, 0), .1, 24, caps=False)
# the burner: five wicks one inside another, fed from below
lathe((O, 'brass'), [(.225, .142), (.225, .165), (.190, .180), (.070, .205), (.052, .24), (.050, .44), (.075, .47), (.150, .50), (.165, .53), (.165, .60), (.150, .625), (.120, .635), (.118, .690), (.104, .692)], (0, 0, 0), .56, 28, caps=False)
for r in (.095, .072, .049, .026):
    lathe((O, 'brass'), [(r, .66), (r, .735), (r - .010, .735), (r - .010, .66)], (0, 0, 0), .40, 24, caps=False)
lathe((O, 'dark'), [(.110, .682), (.001, .684)], (0, 0, 0), .10, 24, caps=False)
for k in range(12):
    beam((O, 'brass'), P(k * 30, .166, .535), P(k * 30, .166, .597), .012, .006, .32, .001, up=P(k * 30, 1, 0))
for a in (90, 270):
    lathe((O, 'brass'), [(.022, 0), (.026, .008), (.022, .016)], P(a, .200, .56), .6, 12, turn(a) @ rot((1, 0, 0), 90))
    beam((O, 'brass'), P(a, .15, .56), P(a, .20, .56), .010, .010, .5, .002)
lathe((O, 'chimney'), [(.118, .69), (.118, .80), (.098, .90), (.070, 1.02), (.062, 1.35), (.064, 1.52)], (0, 0, 0), .8, 24, caps=False)

# ================================================================== the wheel of the works, about its own hub, facing +z
W = 'wheel'
lathe((W, 'brass'), [(.148, -.011), (.160, -.015), (.174, -.008), (.176, 0), (.174, .008), (.160, .015), (.148, .011), (.148, -.011)], (0, 0, 0), .60, 40, rot((1, 0, 0), 90), caps=False)
for k in range(6):
    a = np.radians(k * 60)
    q = [np.array([np.sin(a + s) * r, np.cos(a + s) * r, 0]) for r, s in ((.02, 0), (.06, .16), (.105, .16), (.152, 0))]
    tube((W, 'brass'), q, np.array([.011, .008, .007, .010]), .58, 6)
lathe((W, 'brass'), [(.036, -.016), (.040, 0), (.034, .018), (.018, .026)], (0, 0, 0), .60, 16, rot((1, 0, 0), 90))
# ------------------------------------------------------------------ and the weight on its cable
lathe(('weight', 'iron'), [(.020, -.112), (.047, -.108), (.052, -.096), (.052, -.040), (.046, -.036), (.046, -.032), (.052, -.028), (.052, .030), (.046, .034), (.046, .038), (.052, .042), (.050, .088), (.030, .104), (.010, .112)], (0, 0, 0), .50, 16)
tube(('weight', 'iron'), [(.02 * np.sin(a), .128 + .02 * np.cos(a), 0) for a in np.arange(0, 6.28, .6)], .005, .5, 5, close=True)

# ================================================================== the keeper's room
B_ = 'bed'
X, Z0, Z1 = 1.30, -6.10, -2.80
fl = .024
# boards underfoot
x = -X
while x < X - .02:
    e = min(X, x + U(.15, .20))
    z = Z0
    while z < Z1 - .05:
        z2 = min(Z1 + .05, z + U(1.1, 2.4))
        block((B_, 'wood'), ((x + e) / 2, fl + U(-.001, .002), (z + z2) / 2), ((e - x) / 2 - .0002, .010, (z2 - z) / 2), U(.40, .56), along='z', ch=.004)
        z = z2
    x = e
# boards to the height of a hand, a rail, and plaster over it


def lining(o, d, inward, length, skip=()):
    o, d, inward = (np.asarray(q, float) for q in (o, d, inward))
    t = 0
    while t < length - .01:
        e = min(length, t + U(.085, .105))
        m = o + d * (t + e) / 2
        if not any(a < (t + e) / 2 < b for a, b in skip):
            R = np.column_stack([d, [0, 1, 0], inward])
            block((B_, 'wood'), m + inward * .014 + [0, .53, 0], ((e - t) / 2 - .0002, .395, .010), U(.40, .54), R, .004, along='y')
        t = e
    m = o + d * length / 2
    R = np.column_stack([d, [0, 1, 0], inward])
    block((B_, 'dark'), m + inward * .002 + [0, .5, 0], (length / 2, .45, .004), .12, R, .001)
    block((B_, 'wood'), m + inward * .020 + [0, .095, 0], (length / 2, .062, .017), .36, R, .008)
    block((B_, 'wood'), m + inward * .030 + [0, .945, 0], (length / 2, .020, .032), .40, R, .010)
    block((B_, 'wood'), m + inward * .022 + [0, .905, 0], (length / 2, .022, .016), .36, R, .006)


lining((-X, 0, Z0), (0, 0, 1), (1, 0, 0), Z1 - Z0 - .02)
lining((X, 0, Z0), (0, 0, 1), (-1, 0, 0), Z1 - Z0 - .02)
lining((-X, 0, Z0), (1, 0, 0), (0, 0, 1), 2 * X)
# overhead
x = -X
while x < X - .02:
    e = min(X, x + U(.13, .17))
    block((B_, 'wood'), ((x + e) / 2, 2.402 + U(-.002, .002), (Z0 + Z1) / 2), ((e - x) / 2 - .0002, .011, (Z1 - Z0) / 2 + .02), U(.32, .44), along='z', ch=.004)
    x = e
for z in (-3.42, -4.42, -5.42):
    block((B_, 'wood'), (0, 2.325, z), (X + .02, .068, .062), .34, None, .014)
for s in (-1, 1):
    block((B_, 'wood'), (s * (X - .022), 2.372, (Z0 + Z1) / 2), (.024, .024, (Z1 - Z0) / 2), .36, None, .012, along='z')
# the window: a deep sill, four panes, a catch
wx, wy, wz = .45, 1.60, -6.18
block((B_, 'wood'), (wx, 1.300, -6.13), (.39, .017, .105), .48, None, .008)
for s in (-1, 1):
    block((B_, 'wood'), (wx + s * .335, wy, -6.115), (.036, .335, .030), .42, None, .008, along='y')
    block((B_, 'wood'), (wx + s * .285, wy, wz), (.022, .285, .022), .46, None, .006, along='y')
    block((B_, 'wood'), (wx, wy + s * .270, wz), (.262, .022, .022), .46, None, .006)
block((B_, 'wood'), (wx, 1.965, -6.112), (.385, .034, .034), .42, None, .010)
block((B_, 'wood'), (wx, wy, wz), (.011, .25, .016), .46, None, .004, along='y')
block((B_, 'wood'), (wx, wy, wz), (.262, .011, .015), .46, None, .004)
beam((B_, 'brass'), (wx + .275, wy - .03, wz + .030), (wx + .275, wy + .05, wz + .034), .012, .010, .55, .003)
tube((B_, 'brass'), [(wx - .42, 1.955, -6.035), (wx + .42, 1.955, -6.035)], .008, .5, 7)
for s in (-1, 1):
    fluted((B_, 'linen'), [(.070, 1.955), (.062, 1.86), (.045, 1.62), (.032, 1.50), (.040, 1.44), (.060, 1.22), (.066, 1.16)][::-1], (wx + s * .345, 0, -6.030), 6, .22, .66)
    beam((B_, 'iron'), (wx + s * .40, 1.955, -6.10), (wx + s * .40, 1.955, -6.03), .010, .010, .4, .002)

# --- the bed is built into the room, as they are where the wind gets in
bx0, bx1, bz0, bz1 = -1.262, -.395, -6.03, -4.03
for z in (bz0 + .03, bz1 - .03):
    block((B_, 'wood'), (bx1, 1.16, z), (.034, 1.125, .034), .40, None, .012, along='y')
    lathe((B_, 'wood'), [(.036, -.02), (.048, 0), (.036, .02)], (bx1, .60, z), .40, 12)
block((B_, 'wood'), (bx1, 2.165, (bz0 + bz1) / 2), (.018, .095, 1.00), .42, None, .008, along='z')
for k in range(9):
    # a wave cut along the bottom of it
    z = bz0 + .14 + k * .215
    lathe((B_, 'wood'), [(.085, -.012), (.085, .012)], (bx1, 2.085, z), .42, 16, rot((0, 0, 1), 90))
block((B_, 'wood'), (bx1 + .012, 2.268, (bz0 + bz1) / 2), (.034, .013, 1.03), .38, None, .006, along='z')
# its side, and two drawers under it
block((B_, 'wood'), (bx1, .455, (bz0 + bz1) / 2), (.022, .095, .962), .43, None, .010, along='z')
for k in range(2):
    z = bz0 + .53 + k * .94
    block((B_, 'wood'), (bx1 - .004, .215, z), (.020, .125, .425), .39 + k * .04, None, .010, along='z')
    block((B_, 'wood'), (bx1 + .012, .215, z), (.010, .085, .375), .46, None, .008, along='z')
    for s in (-1, 1):
        lathe((B_, 'brass'), [(.012, 0), (.008, .012), (.017, .024), (.001, .032)], (bx1 + .020, .225, z + s * .20), .55, 10, rot((0, 0, 1), -90), caps=False)
block((B_, 'dark'), ((bx0 + bx1) / 2, .20, (bz0 + bz1) / 2), ((bx1 - bx0) / 2 - .02, .165, .985), .14)
# the foot of it, boarded
for k in range(6):
    xx = bx0 + .07 + k * .142
    block((B_, 'wood'), (xx, .56, bz1 - .012), (.069, .52, .011), U(.38, .46), None, .005, along='y')
block((B_, 'wood'), ((bx0 + bx1) / 2, 1.09, bz1 - .012), ((bx1 - bx0) / 2, .020, .026), .40, None, .009)
# straw, a tick over it, and two blankets that were slept in
u, v_ = np.meshgrid(np.linspace(0, 1, 12), np.linspace(0, 1, 26), indexing='ij')
edge = np.minimum(np.minimum(u, 1 - u) * .82, np.minimum(v_, 1 - v_) * 1.95)
sheet((B_, 'linen'), bx0 + .015 + u * (bx1 - bx0 - .04), .470 + .125 * np.clip(edge / .05, 0, 1) ** .5 + .012 * lumps(u, v_ * 2, 3), bz0 + .02 + v_ * 1.94, .60)
n1, n2 = 20, 34
u, v_ = np.meshgrid(np.linspace(0, 1, n1), np.linspace(0, 1, n2), indexing='ij')
run = u * 1.10
flatw = bx1 - bx0 + .015
xs = bx0 + .01 + np.minimum(run, flatw) + .030 * np.clip((run - flatw) / .10, 0, 1)
ys = .617 - np.maximum(0, run - flatw) * 1.0
fold = lumps(u * 1.1, v_ * 1.5, 11, 9)
z = -5.33 + v_ * 1.26 + .03 * np.sin(u * 5) * (1 - v_)
inside = np.clip((flatw - run) / .05, 0, 1)
body = .055 * np.exp(-((u - .42) / .24) ** 2) * (.4 + .6 * np.sin(np.clip(v_ * 1.2, 0, 1) * np.pi))
ys = ys + inside * (.020 * fold + body) - .012 * (1 - inside) * 0
xs = xs + (1 - inside) * (.014 * np.sin(v_ * 26) + .010 * fold)
sheet((B_, 'wool'), xs, ys, z, .52 + .16 * (np.abs(v_ - .86) < .05), up=(.4, 1, 0))
# the sheet, turned back over them
v3 = np.linspace(0, 1, 7)
u3, v3 = np.meshgrid(np.linspace(0, 1, n1), v3, indexing='ij')
sheet((B_, 'linen'), bx0 + .012 + u3 * (flatw - .02), .640 + .014 * lumps(u3 * 1.1, v3, 21, 9) + .055 * np.exp(-((u3 - .42) / .24) ** 2) * .5 + .012 * np.sin(v3 * np.pi), -5.37 + v3 * .21, .74)
# a pillow with the shape of a head in it
a, b = np.meshgrid(np.linspace(-1, 1, 18), np.linspace(-1, 1, 14), indexing='ij')
pil = np.clip((1 - np.abs(a) ** 3.2) * (1 - np.abs(b) ** 3.2), 0, 1) ** .45
sheet((B_, 'linen'), -.83 + a * .345, .580 + pil * (.125 - .055 * np.exp(-((a / .42) ** 2 + ((b - .1) / .55) ** 2))) + .008 * lumps(a, b, 5, 5) * pil, -5.73 + b * .205, .78)
for z in (bz0 + .115, bz1 - .125):
    fluted((B_, 'wool'), [(.085, 2.09), (.080, 1.9), (.060, 1.45), (.040, 1.16), (.036, 1.12), (.048, 1.06), (.075, .86), (.082, .66)][::-1], (bx1 + .012, 0, z), 7, .20, .46)
    lathe((B_, 'rope'), [(.042, 1.105), (.050, 1.12), (.050, 1.14), (.042, 1.155)], (bx1 + .012, 0, z), .6, 12, caps=False)

# --- the stove
s0 = np.array([.90, 0, -5.70])
for i in range(3):
    for j in range(3):
        block((B_, 'stone'), (.62 + i * .27, .042, -5.96 + j * .27), (.132, .014 + U(0, .003), .132), U(.38, .5), None, .008)
lathe((B_, 'iron'), [(.15, .16), (.205, .18), (.215, .20), (.205, .23), (.232, .32), (.240, .42), (.226, .52), (.196, .60), (.190, .62), (.232, .645), (.236, .665), (.225, .680), (.07, .684)], s0, .40, 28)
for k in range(3):
    a = 60 + 120 * k
    tube((B_, 'iron'), [s0 + P(a, .15, .20), s0 + P(a, .20, .14), s0 + P(a, .185, .09), s0 + P(a, .225, .058)], np.array([.024, .022, .017, .024]), .40, 7)
for r, y in ((.128, .690), (.060, .695)):
    lathe((B_, 'iron'), [(r - .02, y - .012), (r - .014, y), (r, y), (r + .006, y - .012)], s0, .36, 24, caps=False)
block((B_, 'iron'), s0 + [0, .40, .228], (.090, .080, .016), .44, None, .010)
block((B_, 'iron'), s0 + [0, .265, .216], (.075, .024, .014), .40, None, .006)
for k in range(4):
    block((B_, 'dark'), s0 + [(k - 1.5) * .036, .385, .245], (.007, .030, .002), .05, None, .001)
lathe((B_, 'brass'), [(.010, 0), (.010, .03), (.017, .036), (.001, .05)], s0 + [.070, .43, .240], .5, 10, rot((1, 0, 0), 90), caps=False)
pipe = s0 + [0, 0, -.13]
lathe((B_, 'iron'), [(.070, .67), (.070, .70), (.056, .71), (.056, 1.28), (.063, 1.285), (.063, 1.32), (.056, 1.325), (.056, 1.88), (.063, 1.885), (.063, 1.92), (.056, 1.925), (.056, 2.40)], pipe, .38, 18, caps=False)
lathe((B_, 'iron'), [(.12, 2.388), (.12, 2.376), (.060, 2.350)][::-1], pipe, .40, 18, caps=False)
lathe((B_, 'iron'), [(.075, 2.80), (.075, 3.72), (.082, 3.73), (.082, 3.77)], pipe, .40, 12, caps=False)
lathe((B_, 'iron'), [(.13, 3.86), (.05, 3.94), (.001, 3.95)], pipe, .40, 12)
for k in range(3):
    beam((B_, 'iron'), pipe + P(k * 120, .08, 3.74), pipe + P(k * 120, .10, 3.88), .010, .010, .4, .002)
# coal, and what it is lifted with
lathe((B_, 'iron'), [(.075, .034), (.078, .05), (.112, .22), (.118, .225)], (.47, 0, -5.80), .40, 16, caps=False)
lathe((B_, 'dark'), [(.108, .205), (.05, .225), (.001, .222)], (.47, 0, -5.80), .10, 12, caps=False)
for k in range(9):
    a = k * 40
    block((B_, 'dark'), np.array([.47, .222, -5.80]) + P(a, .06 if k % 2 else .025, 0), (.026, .018, .022), .13, rot((U(-1, 1), 1, U(-1, 1)), U(0, 90)), .006)
tube((B_, 'iron'), [(.47 + .11 * np.cos(t), .225 + .10 * np.sin(t), -5.80) for t in np.linspace(0, np.pi, 9)], .005, .4, 5)
tube((B_, 'iron'), [(.585, .036, -5.95), (.600, .40, -6.02), (.602, .56, -6.045), (.618, .60, -6.045)], .007, .42, 6)

# --- a rug made of what was left of other things
for k in range(11):
    zz = -4.98 + k * .118
    w = .40 + .012 * np.sin(k * 2.1)
    block((B_, 'wool'), (.10, .042, zz), (w, .008, .0565), [.40, .62, .34, .55, .72, .38, .58, .33, .66, .44, .5][k], None, .006)

# --- a shelf over the table
for y, d in ((1.50, .125), (1.83, .105)):
    block((B_, 'wood'), (X - d, y, -4.40), (d, .014, .62), .44, None, .006, along='z')
    block((B_, 'wood'), (X - 2 * d + .006, y + .030, -4.40), (.005, .012, .61), .40, None, .003, along='z')
for z in (-4.95, -3.85):
    block((B_, 'wood'), (X - .013, 1.62, z), (.013, .28, .022), .38, None, .005, along='y')
    for y, d in ((1.50, .19), (1.83, .16)):
        beam((B_, 'wood'), (X - .02, y - d * .8, z), (X - d, y - .012, z), .022, .022, .38, .004)
# pegs by the door
block((B_, 'wood'), (.92, 1.62, Z1 - .012), (.30, .040, .012), .40, None, .006)
for xx in (.72, .92, 1.12):
    tube((B_, 'iron'), [(xx, 1.61, Z1 - .02), (xx, 1.60, Z1 - .07), (xx, 1.635, Z1 - .092)], .007, .45, 6)

# ================================================================== the ground floor
G = 'ground'
for k in range(9):
    r = .055 + k * .088
    f_ = lambda a, q: np.array([q * np.sin(a), 0, q * np.cos(a) * .72])
    pts = [f_(a, r) + [.05, .030 + .010, -.25] for a in np.linspace(0, 2 * np.pi, 40, endpoint=False)]
    v = []
    tube((G, 'wool'), pts, .046, [.62, .40, .56, .34, .60, .44, .70, .36, .50][k], 6, close=True)
for q in A[(G, 'wool')]:
    q[0][:, 1] = .030 + (q[0][:, 1] - .040) * .22 + .004
for k in range(5):
    for j in range(2 if k < 4 else 1):
        r = .30 - j * .075
        o = P(138, 1.52, .062 + k * .062)
        tube((G, 'rope'), [o + [(r + .012 * np.sin(a * 2 + k)) * np.sin(a), .008 * np.sin(a * 3 + k + j), r * np.cos(a)] for a in np.linspace(0, 2 * np.pi, 26, endpoint=False)], .034, U(.52, .66), 7, close=True)

# ================================================================== the ground about the light
Y = 'yard'


plainer = ('yard', 'bothya', 'bothyb', 'chapel', 'cairn')


def rubble(at, d, half, tone=None, lean=0.0, c=.028, into='yard'):
    """One rough stone: `half` is half its length along d, its height and its thickness."""
    d = unit(np.asarray(d, float))
    s = np.array([d[2], 0, -d[0]])
    p = []
    for e in (-1, 1):
        for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = d * e * half[0] * U(.84, 1.06) + np.array([0, 1, 0]) * j * half[1] * U(.84, 1.05) + s * i * half[2] * U(.80, 1.08)
            p.append(np.asarray(at, float) + q + d * lean * j * half[1])
    tone = U(.46, .74) if tone is None else tone
    hexa((into, 'stone'), p, tone, c)
    if into in plainer:
        hexa((into + 'far', 'stone'), p, tone * .96, 0)  # what stands in for it from far off


# --- a dry wall round the station, to walk along in the dark; it has been let go
walls = [[(-4.6, 9.2), (-8.6, 7.4), (-11.0, 3.4), (-11.4, -2.0), (-10.2, -7.0), (-7.0, -10.4), (-3.0, -11.5)],
         [(1.5, -11.7), (6.0, -10.6), (9.3, -7.4), (10.7, -2.4), (10.4, 2.6)]]
fence = []
for line in walls:
    line = np.array(line, float)
    ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    from_, to_ = 0, ln[-1]
    smooth = lambda t: np.array([np.interp(t, ln, line[:, 0]), 0, np.interp(t, ln, line[:, 1])])
    at_ = lambda t: (smooth(t - .5) + smooth(t) + smooth(t + .5)) / 3
    broken = [(to_ * U(.30, .36), 1.5), (to_ * U(.70, .78), 1.0)]

    def tall(t):
        h = .98 + .10 * np.sin(t * 1.3) + .06 * np.sin(t * 3.1)
        for m, w in broken:
            h *= 1 - .80 * np.exp(-((t - m) / w) ** 2)
        return h * min(1, .45 + t * .7, .45 + (to_ - t) * .7)
    y0, k = -.42, 0
    while y0 < 1.05:
        hh = [.24, .22, .20, .18, .17, .15, .14, .13][min(k, 7)]
        t = U(-.2, 0)
        while t < to_:
            w = U(.30, .62)
            m = t + w / 2
            if y0 + hh * .6 < tall(m):
                a, b = at_(m - .1), at_(m + .1)
                rubble(at_(m) + [0, y0 + hh / 2, 0] + np.array([U(-.02, .02), 0, U(-.02, .02)]), b - a, (w / 2 + .012, hh / 2 + .012, .27 - .055 * max(0, y0)))
            t += w
        y0 += hh
        k += 1
    # the cope: stones set on edge, most of them still there
    t = .2
    while t < to_ - .2:
        if U(0, 1) < .84 and tall(t) > .7:
            top = tall(t)
            lv = -.42
            for q in [.24, .22, .20, .18, .17, .15, .14, .13]:
                if lv + q * .6 >= top:
                    break
                lv += q
            a, b = at_(t - .1), at_(t + .1)
            rubble(at_(t) + [0, lv + .10, 0], b - a, (.065, .135, .235), lean=U(.1, .5), c=.022)
        t += U(.15, .20)
    # what has come down lies at the foot of it
    for m, w in broken:
        for _ in range(14):
            q = at_(m + U(-1.1, 1.1) * w) + np.array([U(-.9, .9), U(-.02, .08), U(-.9, .9)])
            rubble(q, (U(-1, 1), U(-.2, .2), U(-1, 1)), (U(.13, .26), U(.08, .13), U(.11, .2)))
    t = .5
    while t < to_:
        fence.append((at_(t), at_(t + .1) - at_(t), max(.0, tall(t))))
        t += 1.0

# --- slabs in the turf, where feet have always gone
for path in ([(3.5, 6.5), (2.4, 6.1), (1.1, 5.6), (.1, 4.7)], [(-.9, 5.3), (-3.2, 5.2), (-5.0, 3.4), (-5.6, .6), (-5.4, -2.6), (-4.6, -5.6), (-3.0, -8.0), (-1.2, -10.0), (-.8, -12.4)]):
    path = np.array(path)
    ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    t = 0
    while t < ln[-1]:
        x, z = np.interp(t, ln, path[:, 0]), np.interp(t, ln, path[:, 1])
        r, m = U(.27, .40), 6
        a0 = U(0, 6)
        ring_ = [np.array([x + U(-.1, .1) + r * U(.8, 1.1) * np.sin(a0 - i / 6 * 6.283), 0, z + r * U(.75, 1.05) * np.cos(a0 - i / 6 * 6.283)]) for i in range(6)]
        c_ = np.mean(ring_, 0)
        v, f = [], []
        for y, k in ((-.14, 1.0), (.012, 1.0), (.030, .93)):
            v += [c_ + (q - c_) * k + [0, y + U(-.003, .003), 0] for q in ring_]
        v.append(c_ + [0, .031, 0])
        for i in range(6):
            j = (i + 1) % 6
            for l in (0, 6):
                f += [(l + i, l + j, l + 6 + j), (l + i, l + 6 + j, l + 6 + i)]
            f.append((12 + i, 12 + j, 18))
        v = np.array(v)
        w = v - c_ + [0, .02, 0]
        w[:, 1] = np.where(v[:, 1] > .02, .5, 0)
        put((Y, 'stone'), v, f, v[:, [0, 2]] + U(0, 5), U(.44, .62), .3, None, w)
        A.setdefault((Y + 'far', 'stone'), []).append(tuple(np.copy(x) for x in A[(Y, 'stone')][-1]))  # too plain to be made plainer
        t += U(.62, .82)

# --- slates, and what closes the gables under them
def slates(o, across, down, na, nd, w, h):
    o, across, down = (np.asarray(q, float) for q in (o, across, down))
    n = unit(np.cross(down, across))
    n = n if n[1] > 0 else -n
    for r in range(nd):
        for i in range(-1, na):
            u0, u1 = (i + (r % 2) * .5) * w, (i + 1 + (r % 2) * .5) * w
            u0, u1 = max(u0, 0), min(u1, na * w)
            if u1 - u0 < .03:
                continue
            if U(0, 1) < .025:
                continue
            q = o + across * (u0 + u1) / 2 + down * (r + .5) * h
            a = q + n * .004
            pts = []
            for e, lift in ((-1, .004), (1, .022)):
                for sx, sy in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
                    pts.append(a + across * sx * ((u1 - u0) / 2 - .003) + down * e * h * (.62 if e > 0 else .55) + n * (lift + sy * .012))
            hexa((Y, 'slate'), pts, U(.30, .46), .002)


g1 = np.arctan(.45 / 3.9)
dn = np.array([np.cos(g1), -np.sin(g1), 0])
nn = np.array([np.sin(g1), np.cos(g1), 0])
slates(np.array([4.75, 3.22, -2.33]) + nn * .081 - dn * 2.05 + [0, 0, -4.5], (0, 0, 1), dn, 28, 12, 9.0 / 28, 4.1 / 12)
g2 = np.arctan(.5 / 3.6)
dn2 = np.array([0, -np.sin(g2), -np.cos(g2)])
nn2 = np.array([0, np.cos(g2), -np.sin(g2)])
slates(np.array([-1.75, 2.9, -4.75]) + nn2 * .081 - dn2 * 1.875, (1, 0, 0), dn2, 11, 11, 3.5 / 11, 3.75 / 11)
under = lambda x: 3.22 - (x - 4.75) * np.tan(g1)
for z in (1.75, -6.4):
    for x0, x1 in ((2.31, 3.35), (3.35, 4.4), (4.4, 5.45), (5.45, 6.49)):
        hexa((Y, 'wall'), [(x, y, z + s) for x in (x0, x1) for y, s in ((2.74, -.19), (2.74, .19), (under(x), .19), (under(x), -.19))], .80, .002)
block((Y, 'wall'), (6.3, 2.90, -2.33), (.19, .16, 4.2), .80, None, .002, along='z')
# a gutter down the low side, and a pipe to the butt
edge = np.array([4.75, 3.22, 0]) + dn * 2.10
tube((Y, 'iron'), [edge + [.02, -.05, z] for z in np.linspace(-6.75, 2.15, 9)], .055, .42, 8)
tube((Y, 'iron'), [edge + [.02, -.08, 1.35], edge + [-.02, -.24, 1.35], [6.62, 2.50, 1.35], [6.60, 1.40, 1.35], [6.72, 1.18, 1.35]], .040, .42, 8)
for y in (2.35, 1.55):
    block((Y, 'iron'), (6.55, y, 1.35), (.05, .02, .06), .40, None, .004)

# --- peats, cut and stacked to dry against the keeper's wall
for lv in range(6):
    for i in range(9 - lv // 2):
        for j in range(2):
            block((Y, 'peat'), (-1.98 - j * .235 + lv * .022, .05 + lv * .115, -5.98 + i * .285 + lv * .06 + U(-.02, .02)), (.115 + U(-.01, .012), .060, .135 + U(-.012, .010)), U(.15, .27), rot((U(-.2, .2), 1, U(-.2, .2)), U(-7, 7)), .016)

# --- a boat, keel up on two baulks: nobody has had her in the water this year
bo = np.array([-8.2, 0, -3.6])
BR = rot((0, 1, 0), 14)
st = np.linspace(-1, 1, 15)
half = lambda t: .74 * (1 - np.abs(t) ** 2.4) ** .72 + .015
deep = lambda t: .60 + .15 * np.abs(t) ** 2.2
planks_ = 6
for side in (-1, 1):
    for p_ in range(planks_):
        v, f, uv = [], [], []
        for i, t in enumerate(st):
            for e, off_ in ((p_ / planks_, .016), ((p_ + 1) / planks_, .0)):
                a = e * np.pi / 2
                w = half(t) * np.sin(a) ** .8
                hh = .30 + deep(t) * np.cos(a) ** .9
                v.append(bo + BR @ np.array([side * (w + off_ * (1 if p_ else 0)), hh + (.0 if p_ else 0), t * 2.05]))
                uv.append([e * 1.2, t * 2.05])
        for i in range(len(st) - 1):
            f += [(2 * i, 2 * i + 1, 2 * i + 3), (2 * i, 2 * i + 3, 2 * i + 2)]
        v = np.array(v)
        put((Y, 'hull'), v, f, uv, U(.50, .66), .2, None, (v - bo) * [1, 1, 1] - [0, .2, 0] + BR @ np.array([side * .5, 0, 0]))
keel = [bo + BR @ np.array([0, .30 + deep(t) + .02, t * 2.05]) for t in st]
for p_, q in zip(keel, keel[1:]):
    beam((Y, 'wood'), p_, q, .055, .085, .44, .006)
for t in (-.98, .98):
    beam((Y, 'wood'), bo + BR @ np.array([0, .27, t * 2.05]), bo + BR @ np.array([0, .30 + deep(t) + .04, t * 2.05]), .07, .06, .44, .006, up=BR @ np.array([0, 0, 1.]))
for side in (-1, 1):
    gw = [bo + BR @ np.array([side * (half(t) + .018), .30, t * 2.05]) for t in st]
    for p_, q in zip(gw, gw[1:]):
        beam((Y, 'wood'), p_, q, .04, .065, .46, .005)
for t in (-.55, .55):
    beam((Y, 'wood'), bo + BR @ np.array([-.95, .13, t * 2.05]), bo + BR @ np.array([.95, .13, t * 2.05]), .20, .27, .42, .02)

# --- a line for washing, between two posts
wa, wb = np.array([-6.2, 0, 7.0]), np.array([-9.4, 0, 3.2])
for p_, l in ((wa, (.05, 0, .06)), (wb, (-.07, 0, -.05))):
    beam((Y, 'wood'), p_ - [0, .3, 0], p_ + np.array([l[0], 2.25, l[2]]), .11, .11, .44, .018, up=(1, 0, 0))
    d = unit(np.cross(wb - wa, (0, 1, 0)))
    beam((Y, 'wood'), p_ + np.array([l[0], 2.08, l[2]]) - d * .26, p_ + np.array([l[0], 2.08, l[2]]) + d * .26, .07, .07, .42, .012)
line_ = lambda t: wa * (1 - t) + wb * t + np.array([0, 2.13 - .30 * np.sin(np.pi * t), 0])
tube((Y, 'rope'), [line_(t) for t in np.linspace(0, 1, 15)], .021, .5, 5)


def hang(t0, t1, outline, tone, seed):
    """Cloth on the line: outline(k) gives how far it reaches either side of its middle, k from 0 at the top to 1."""
    n1, n2 = 15, 13
    X_, Y_, Z_ = (np.zeros((n1, n2)) for _ in range(3))
    long, drop = np.linalg.norm(line_(t1) - line_(t0)), outline(None)
    side_ = unit(np.cross(wb - wa, (0, 1, 0)))
    for i in range(n1):
        for j in range(n2):
            k = j / (n2 - 1)
            lo, hi = outline(k)
            u = lo + (hi - lo) * i / (n1 - 1)
            p_ = line_(t0 + (t1 - t0) * u) - [0, k * drop, 0]
            p_ = p_ + side_ * (.05 * k * np.sin(u * 13 + seed) + .06 * k * np.sin(u * 5 + seed * 2 + k * 2))
            X_[i, j], Y_[i, j], Z_[i, j] = p_
    sheet(('wash', 'linen'), X_, Y_, Z_, tone, up=tuple(side_))


sheet_ = lambda k: 1.45 if k is None else (0, 1)
hang(.10, .40, sheet_, .72, 1)
# a nightshirt, hung by the shoulders with its arms out
shirt = lambda k: 1.25 if k is None else ((-.05, 1.05) if k < .16 else (.26 - .10 * k, .74 + .10 * k))
hang(.50, .80, shirt, .66, 4)

# --- a staff for signals
fs = np.array([7.6, 0, 6.3])
lathe((Y, 'wood'), [(.075, -.5), (.075, .6), (.066, 2.5), (.050, 5.6), (.045, 5.62)], fs, .55, 10, caps=False)
lathe((Y, 'iron'), [(.05, 5.60), (.085, 5.64), (.085, 5.70), (.03, 5.76), (.001, 5.77)], fs, .45, 10, caps=False)
beam((Y, 'wood'), fs + [-.85, 4.3, 0], fs + [.85, 4.36, .1], .055, .055, .5, .01)
tube((Y, 'rope'), [fs + [.78, 4.3, .09], fs + [.42, 2.6, .10], fs + [.09, 1.1, .02]], .018, .5, 5)
block((Y, 'iron'), fs + [.075, 1.1, 0], (.018, .09, .016), .4, None, .005, along='y')

# --- creels, and an anchor that is too heavy to steal
for i, (x, y, z, a) in enumerate(((-3.6, 0, 7.5, 20), (-4.35, 0, 7.75, -12), (-3.95, .43, 7.6, 40))):
    R = turn(a)
    o = np.array([x, y, z])
    for s_ in (-1, 1):
        beam((Y, 'wood'), o + R @ np.array([-.36, .035, s_ * .20]), o + R @ np.array([.36, .035, s_ * .20]), .05, .05, .46, .006)
    for k in range(5):
        beam((Y, 'wood'), o + R @ np.array([-.30 + k * .15, .07, -.23]), o + R @ np.array([-.30 + k * .15, .07, .23]), .08, .02, .50, .003, up=(0, 1, 0))
    for k in range(3):
        xx = -.33 + k * .33
        tube((Y, 'wood'), [o + R @ np.array([xx, .06 + .36 * np.sin(b), .22 * np.cos(b)]) for b in np.linspace(0, np.pi, 9)], .017, .44, 6)
    # netting, taken as a skin: its mesh is finer than anybody will see from where he stands
    bb = np.linspace(.0, np.pi, 11)
    uu = np.linspace(-.33, .33, 5)
    G_ = np.array([[o + R @ np.array([u_, .06 + .345 * np.sin(b), .205 * np.cos(b)]) for b in bb] for u_ in uu])
    sheet((Y, 'net'), G_[..., 0], G_[..., 1], G_[..., 2], U(.26, .34), up=(0, 1, 0))
an = np.array([-3.35, 0, 3.95])
tube((Y, 'iron'), [an + [0, .06, 0], an + [-.62, 1.32, -.72]], .045, .38, 8)
tube((Y, 'iron'), [an + np.array([.46 * np.cos(b), .34 - .32 * np.sin(b), -.40 * np.cos(b) * .9 + .02]) for b in np.linspace(.05, np.pi - .05, 11)], np.array([.022, .035, .045, .052, .058, .060, .058, .052, .045, .035, .022]), .38, 8)
tube((Y, 'iron'), [an + [-.62 + .075 * np.sin(b), 1.40 + .075 * np.cos(b), -.72] for b in np.arange(0, 6.28, .6)], .016, .38, 6, close=True)
beam((Y, 'wood'), an + [-.90, 1.12, -.36], an + [-.20, 1.18, -.90], .10, .10, .42, .02)
for k in range(13):
    q = an + np.array([.35 + .10 * k, .035 + .03 * (k % 2), .15 + .22 * np.sin(k * .55)])
    d = np.array([1, 0, .55 * np.cos(k * .55)])
    d = unit(d)
    u_ = np.array([0, 1, 0]) if k % 2 else np.cross(d, (0, 1, 0))
    tube((Y, 'iron'), [q + d * .062 * np.cos(b) + u_ * .034 * np.sin(b) for b in np.arange(0, 6.28, .7)], .013, .36, 5, close=True)
# a pebble or a tuft is set out by the game itself, many times over
for k in range(3):
    n_ = len(A[(Y, 'stone')])
    rubble((0, .02, 0), (1, 0, .2 * k), (.13, .07, .10), .60, c=.03)
    A[(f'pebble{k}', 'stone')] = A[(Y, 'stone')][n_:]
    del A[(Y, 'stone')][n_:]
    A[('yardfar', 'stone')].pop()

# ================================================================== the rest of the island
# The two bothies of the Clan MacPhail: beehives of dry stone, a crawl of a passage into each. Whoever slept there, it
# was not keepers. Their mouths look to +z.
def bothy(name, r0, tall, oval, fallen):
    y, k = -.35, 0
    while y < tall:
        h = U(.13, .25) * (1 - .15 * y / tall)
        m = max(0, y + h / 2) / tall
        r = r0 * np.sqrt(max(0, 1 - m ** 2.3)) + .04
        n = max(3, int(2 * np.pi * r / .46))
        a = U(0, 6)
        for i in range(n):
            w = 2 * np.pi / n
            b = a + w * (i + .5 + U(-.12, .12))
            q = np.array([np.sin(b) * r * oval, y + h / 2, np.cos(b) * r])
            if q[2] > 0 and abs(q[0]) < .36 and q[1] < .86:
                continue
            if fallen and q[1] > tall * .62 and np.cos(b - 2.2) > U(-.1, .5):
                continue
            q = q * np.array([U(.97, 1.03), 1, U(.97, 1.03)]) + [0, U(-.03, .03), 0]
            rubble(q, (np.cos(b) * oval, U(-.10, .10), -np.sin(b)), (np.pi * r / n * U(.95, 1.28), h / 2 * U(1.0, 1.35), .20), lean=U(-.16, .16), c=.04, into=name)
        y += h
        k += 1
    if not fallen:
        rubble((0, tall - .02, 0), (1, 0, .3), (.42, .08, .34), .6, into=name)
    # the passage, a man's length, roofed with slabs
    for s_ in (-1, 1):
        for i in range(3):
            for j in range(4):
                rubble((s_ * .50, -.12 + .25 * j, r0 + .02 + i * .38), (0, 0, 1), (.20, .135, .19), into=name)
    for i in range(4):
        rubble((0, .97 + U(-.01, .02), r0 - .12 + i * .33), (1, 0, 0), (.74, .075, .18), .60, into=name)
    # and nothing to be seen inside
    lathe((name, 'dark'), [(r0 * .86, -.3), (r0 * .84, tall * .35), (r0 * .62, tall * .66), (.02, tall * .84)], (0, 0, 0), .02, 14, caps=False)
    for _ in range(26 if fallen else 12):
        b = U(0, 6.28)
        d = r0 + U(.35, 1.5)
        q = np.array([np.sin(b) * d, U(-.02, .06), np.cos(b) * d])
        if abs(q[0]) > .9 or q[2] < 0:
            rubble(q, (U(-1, 1), U(-.2, .2), U(-1, 1)), (U(.12, .27), U(.07, .13), U(.1, .2)), into=name)


bothy('bothya', 1.95, 2.05, 1.0, False)
bothy('bothyb', 1.55, 1.75, 1.15, True)

# a cairn on the highest of the west: field stones heaped by hand, none of them the same, and it leans
y, k = -.2, 0
while y < 1.7:
    r = .95 * (1 - max(0, y) / 2.15) ** .8
    h = U(.075, .125)
    n = max(3, int(6.28 * r / U(.36, .5)))
    for i in range(n):
        b = 6.283 * (i + U(-.3, .3)) / n + k
        d = r * U(.62, .86)
        rubble((np.sin(b) * d + y * .05, y + h + U(-.04, .04), np.cos(b) * d), (np.cos(b), U(-.25, .25), -np.sin(b)), (U(.13, .29), h * U(.9, 1.35), U(.15, .27)), lean=U(-.25, .25), c=.04, into='cairn')
    y += h * 1.75
    k += 1.7
rubble((.09, 1.84, 0), (.25, 1, .1), (.27, .09, .13), .66, into='cairn')
for i in range(12):
    b, d = U(0, 6.28), U(.9, 1.7)
    rubble((np.sin(b) * d, .02, np.cos(b) * d), (U(-1, 1), U(-.2, .2), U(-1, 1)), (U(.1, .22), U(.06, .1), U(.1, .18)), into='cairn')

# Saint Flannan's: rough stones over the plain walls that game/chapel.ts builds, in its own space
LX, LZ, WH = 4.4, 3.4, 2.6
for face, along, length in ((np.array([0, 0, -LZ / 2]), np.array([1., 0, 0]), LX), (np.array([0, 0, LZ / 2]), np.array([1., 0, 0]), LX), (np.array([LX / 2, 0, 0]), np.array([0, 0, 1.]), LZ), (np.array([-LX / 2, 0, 0]), np.array([0, 0, 1.]), LZ)):
    y = -.5
    while y < WH - .04:
        h = min(U(.17, .30), WH + .03 - y)
        t = -length / 2 - .06
        while t < length / 2 + .02:
            w = min(U(.28, .68), length / 2 + .08 - t)
            q = face + along * (t + w / 2) + [0, y + h / 2, 0]
            t += w
            if w < .1:
                continue
            if face[0] < 0 and abs(q[2]) - w / 2 < .50 and y < 1.86 and y + h > -.1:
                e = .43 if y < 1.55 else .62
                a, b = q[2] - w / 2, q[2] + w / 2
                if q[2] < 0:
                    b = min(b, -e)
                else:
                    a = max(a, e)
                if b - a < .1:
                    continue
                q[2], w = (a + b) / 2, b - a
            rubble(q, along, (w / 2 + .006, h / 2 + .006, U(.05, .10)), c=.024, into='chapel')
        y += h
for r_ in range(4):
    inset, y = r_ * .32, WH + r_ * .28
    for face, along, length in ((np.array([0, 0, -LZ / 2 + inset]), np.array([1., 0, 0]), LX - 2 * inset), (np.array([0, 0, LZ / 2 - inset]), np.array([1., 0, 0]), LX - 2 * inset), (np.array([LX / 2 - inset, 0, 0]), np.array([0, 0, 1.]), LZ - 2 * inset), (np.array([-LX / 2 + inset, 0, 0]), np.array([0, 0, 1.]), LZ - 2 * inset)):
        t = -length / 2 - .05
        out = unit(face) if np.linalg.norm(face) > 0 else np.array([0, 0, 1.])
        while t < length / 2:
            w = U(.32, .62)
            rubble(face - out * .10 + along * (t + w / 2) + [0, y + .16, 0], along, (w / 2 + .01, U(.145, .19), .22), lean=U(-.2, .2), into='chapel')
            t += w
for i in range(6):
    for j in range(3):
        rubble((-1.05 + i * .42, WH + 1.14 + U(-.03, .05), -.45 + j * .45), (1, 0, U(-.3, .3)), (.24, .12, .25), into='chapel')

# The top of a stone that stands a finger out of a wall is thinner than a line of the picture, and in the sun it would
# glitter as he walks by. They hold dirt and moss, so they are dark.
for name, upto in (('chapel', 2.56), ('bothya', 1.15), ('bothyb', .95)):
    for near in ('', 'far'):
        for v, f, uv, n, c in A[(name + near, 'stone')]:
            c[(np.asarray(n)[:, 1] > .45) & (v[:, 1] < upto), 0] *= .28

# --- the bones of the island: beds of dark gneiss tilted out of the turf, and the white veins that run through it
def bed(key, at, R, l, h, w, tone, vein=None):
    """One bed of the rock, as the weather leaves it: thinned to its ends, broken across, no face of it quite flat."""
    xs = np.sort(np.concatenate([np.linspace(-1, 1, 6)[1:-1] + rng.uniform(-.1, .1, 4), [-1, 1]]))
    if vein is not None:
        xs = np.sort(np.concatenate([[x for x in xs if abs(x - vein) > .1], [vein, vein + .05]]))
    ring_ = np.array([(-1, -.8), (.1, -1), (1, -.7), (1.05, .35), (.62, .92), (-.2, 1), (-.85, .8), (-1.08, .1)])
    slip = np.zeros(2)
    v = []
    for x in xs:
        end = 1 - .52 * abs(x) ** 3.5
        if rng.uniform() < .35:
            slip = np.array([U(-.10, .10), U(-.12, .04)])  # a crack, and what is past it has settled
        for a_, b_ in ring_:
            v.append(np.array(at) + R @ np.array([x * l + b_ * U(-.05, .05), (b_ * U(.86, 1.1) + slip[1]) * h * end, (a_ * U(.88, 1.1) + slip[0]) * w * end]))
    v, m, tri = np.array(v), len(ring_), []
    n = len(xs)
    for i in range(n - 1):
        t = .98 if vein is not None and abs(xs[i] - vein) < 1e-6 else tone
        for q in range(m):
            a_, b_, c_, d_ = i * m + q, i * m + (q + 1) % m, (i + 1) * m + (q + 1) % m, (i + 1) * m + q
            tri += [((a_, b_, c_), t), ((a_, c_, d_), t)]
    for i in (0, n - 1):
        tri += [((i * m, i * m + q, i * m + q + 1), tone * .9) for q in range(1, m - 1)]
    mid = v.mean(0)
    for f, t in tri:
        c = v[list(f)]
        nn = unit(np.cross(c[1] - c[0], c[2] - c[0]))
        nn = nn if nn @ (c.mean(0) - mid) > 0 else -nn
        e = unit(np.cross(nn, [.3, .1, 1]))
        put((key, 'stone'), c, [(0, 1, 2)], np.stack([c @ e, c @ np.cross(nn, e)], 1), t, 0, np.tile(nn, (3, 1)), np.tile(nn, (3, 1)))


for k in range(4):
    dip = U(9, 20)
    z_, top_ = -.55, -.05
    for i in range(3 + k % 2):
        h, w, l = U(.13, .24), U(.40, .62), U(1.0, 1.75) * (1 - .10 * i)
        R = rot((0, 1, 0), U(-10, 10)) @ rot((0, 0, 1), U(-5, 5)) @ rot((1, 0, 0), dip + U(-4, 4))
        bed(f'crag{k}', (U(-.45, .45), top_ + h * .5, z_), R, l, h, w, U(.40, .56), U(-.55, .55) if i % 2 == k % 2 else None)
        z_ += w * U(.75, 1.0)
        top_ += h * U(.35, .75) * (1 if i < 2 else -.6)
    for _ in range(5):
        rubble((U(-1.5, 1.5), .02, U(-1.1, 1.3)), (U(-1, 1), U(-.3, .3), U(-1, 1)), (U(.08, .2), U(.05, .1), U(.07, .15)), U(.4, .6), c=.03, into=f'crag{k}')

# --- a burrow of a puffin: a lip of turf, and the dark
g_ = 13
aa = np.linspace(-np.pi * .98, np.pi * .98, g_)
rr = np.array([.0, .06, .13, .22, .34, .50])
X_, Y_, Z_ = np.zeros((g_, 6)), np.zeros((g_, 6)), np.zeros((g_, 6))
for i, b in enumerate(aa):
    back = (1 - np.cos(b)) / 2  # 0 at the mouth, 1 behind it
    X_[i] = np.sin(b) * rr * (1.0 + .10 * np.sin(3 * b))
    Z_[i] = np.cos(b) * rr * (.95 + .25 * (1 - back)) - .06 * back
    Y_[i] = np.array([.20, .195, .17, .115, .035, -.05]) * back ** 1.3 + np.array([0, 0, .004, .006, 0, -.05]) * (1 - back ** 1.3)
sheet(('burrow', 'turf'), X_, Y_, Z_, .60)
# the hole goes in under the hump, and is higher than the ground before it
n_ = 9
ring_ = np.array([[np.sin(t) * .115, .078 + np.cos(t) * .080, .055 - np.cos(t) * .038] for t in np.arange(n_) * 6.283 / n_])
put(('burrow', 'dark'), np.vstack([[[0, .078, .055]], ring_]), [(0, 1 + i, 1 + (i + 1) % n_) for i in range(n_)], np.zeros((n_ + 1, 2)), .015, 0, None, np.tile([0, .5, 1.], (n_ + 1, 1)))
# and the earth kicked out of it
for i in range(5):
    rubble((U(-.12, .12), .0, U(.18, .42)), (U(-1, 1), 0, U(-1, 1)), (U(.02, .045), .014, U(.02, .04)), .42, c=.006, into='burrow')

# --- a cushion of thrift, gone brown for the winter with the paper of its flowers still on it
for k in range(2):
    pts, f = [np.array([0, .115, 0])], []
    for j, (r, y) in enumerate(((.12, .095), (.205, .03), (.22, -.05))):
        for i in range(8):
            b = 6.283 * (i + .5 * (j % 2)) / 8
            pts.append(np.array([np.sin(b) * r * U(.85, 1.12), y * U(.85, 1.1), np.cos(b) * r * U(.85, 1.12)]))
    for i in range(8):
        j = (i + 1) % 8
        f.append((0, 1 + i, 1 + j))
        for q in (0, 8):
            f += [(1 + q + i, 9 + q + i, 9 + q + j), (1 + q + i, 9 + q + j, 1 + q + j)]
    v = np.array(pts)
    put((f'thrift{k}', 'turf'), v, f, v[:, [0, 2]], .52, 0, None, v + [0, .06, 0])
    for i in range(9):
        b, r = U(0, 6.28), U(.02, .17)
        q = np.array([np.sin(b) * r, .09 - r * .25, np.cos(b) * r])
        t = q + [U(-.03, .03), U(.07, .12), U(-.03, .03)]
        s_ = .017
        o = [t + d * s_ for d in np.array([[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1.1, 0], [0, -1.1, 0.]])]
        put((f'thrift{k}', 'turf'), np.array(o), [(a_, (a_ + 1) % 4, 4) for a_ in range(4)] + [((a_ + 1) % 4, a_, 5) for a_ in range(4)], np.zeros((6, 2)), .98, 0, None, np.array(o) - t)

# --- a sheep, long since
rib = lambda x, s_, z: tube(('bones', 'bone'), [np.array([s_ * .15 * np.sin(b), .02 + .17 * np.sin(b * .5 + .5) * (1 if b < 2.2 else .6), z + .04 * b]) for b in np.linspace(.1, 2.6, 6)], .010, .92, 4)
for i in range(6):
    for s_ in (-1, 1):
        if (i, s_) != (4, 1):
            rib(0, s_, i * .075)
tube(('bones', 'bone'), [(0, .16, -.12), (.01, .185, .1), (0, .18, .3), (-.02, .13, .52), (.02, .06, .66)], .019, .86, 5)
lathe(('bones', 'bone'), [(.001, -.13), (.032, -.11), (.045, -.02), (.062, .05), (.05, .10), (.001, .12)], (.22, .055, .78), .95, 8, rot((1, 0, .3), 80))
tube(('bones', 'bone'), [(-.3, .02, .1), (-.42, .02, .28)], .012, .9, 5)
tube(('bones', 'bone'), [(.35, .02, .3), (.30, .02, .50)], .012, .9, 5)
rows = [f'[{p_[0]:.2f}, {p_[2]:.2f}, {np.degrees(np.arctan2(d[0], d[2])):.1f}, {h:.2f}]' for p_, d, h in fence]
with open(os.path.join(here, '..', '..', 'src', 'game', 'fence.ts'), 'w') as o:
    o.write('/** The dry wall round the station, a metre at a time: x, z, bearing in degrees, height. Written by tools/rooms/build.py. */\n'
            'export const FENCE: ReadonlyArray<readonly [number, number, number, number]> = [\n  ' + ',\n  '.join(', '.join(rows[i:i + 4]) for i in range(0, len(rows), 4)) + ',\n];\n')

# ------------------------------------------------------------------ how much light a corner keeps
rays = int(os.environ.get('RAYS', 24))
own = {'yard': (.7, None), 'optic': (.4, None), 'wheel': (.15, None), 'weight': (.1, None)}
for room in sorted({k[0] for k in A}):
    far, _ = own.get(room, (1.0, None))
    shade([k for k in A if k[0] == room and k[1] not in ('glass', 'chimney')], far, rays)
    for k in A:
        if k[0] == room and k[1] in ('glass', 'chimney'):
            A[k] = [(v, f, uv, n, np.column_stack([c[:, 0], np.ones(len(c)), c[:, 1]])) for v, f, uv, n, c in A[k]]
# the walls and slabs in four quarters, so that what is behind the player's back is not drawn
for near in ('', 'far'):
    for q in A.pop((Y + near, 'stone')):
        m = q[0].mean(0)
        A.setdefault((f'yard{int(m[0] > 0) + 2 * int(m[2] > -1) + 4 * int(abs(m[0]) > abs(m[2] + 1))}{near}', 'stone'), []).append(q)
parts = []
for (room, stuff), g in sorted(A.items()):
    m, vs, fs, us, ns, cs = 0, [], [], [], [], []
    for v, f, uv, n, c in g:
        vs.append(v), fs.append(f + m), us.append(uv), ns.append(n), cs.append(c)
        m += len(v)
    c = np.concatenate(cs)
    k = np.clip(c[:, 0], 0, 1) * (.22 + .78 * np.clip(c[:, 1], 0, 1))
    parts.append((f'{room}_{stuff}', np.concatenate(vs).astype(F), np.concatenate(fs), np.column_stack([k, k, k, np.ones(len(k))]), unit_rows(np.concatenate(ns)), np.concatenate(us).astype(F)))
write_glb(os.path.join(sys.argv[1], 'rooms.glb'), parts)
print(sum(len(p[2]) for p in parts), 'triangles')

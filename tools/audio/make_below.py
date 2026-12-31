"""Synthesises what is heard under the light into public/assets/audio/*.ogg.  Run: python make_below.py"""
import os, subprocess, tempfile
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SR = 32000
rng = np.random.default_rng(39)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "audio")
T = lambda s: np.arange(int(s * SR)) / SR
N = lambda s: rng.normal(0, 1, int(s * SR))
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], "band", fs=SR, output="sos"), x)
def lp(x, f, o=2): return sosfilt(butter(o, f, fs=SR, output="sos"), x)
def env(t, a, d): return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / d)
def put(dst, at, x, g=1.0):
    i = int(at * SR); n = min(len(x), len(dst) - i)
    if n > 0: dst[i:i + n] += x[:n] * g
RECORDED = ('void', 'sea', 'cellar', 'wind', 'rain', 'oars', 'archdoor', 'archshut', 'door_close', 'crackle')  # now from make_recorded.py
RECORDED_SETS = ('stones', 'cask', 'bolt', 'creak', 'drip', 'step_wood', 'step_stone', 'step_gravel')
def save(name, x, peak, q=3):
    if name in RECORDED or name.startswith(RECORDED_SETS): return
    x = x / max(np.abs(x).max(), 1e-9) * peak
    x[-200:] *= np.linspace(1, 0, 200)
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        sf.write(f.name, x.astype(np.float32), SR)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f.name, "-ac", "1", "-c:a", "libvorbis", "-q:a", str(q),
                        os.path.join(OUT, name + ".ogg")], check=True)
    print(name, round(len(x) / SR, 2))

def knock(size):
    """One stone on another: the bigger, the lower."""
    d = 0.09 + 0.2 * size; t = T(d); f = 520 / (1 + 5 * size)
    return np.sin(2 * np.pi * f * t) * np.exp(-t / (0.02 + 0.05 * size)) + bp(N(d), 300, 2600 - 1500 * size) * np.exp(-t / (0.008 + 0.02 * size)) * 0.7

# Dry stones giving way: a few heavy ones, then small ones, then grit.
def rubble(length, n, heavy):
    x = np.zeros(int(length * SR))
    for i in range(n):
        at = 0.04 + (length * 0.62) * (i / n) ** 1.35 + rng.uniform(0, 0.05)
        put(x, at, knock(rng.uniform(0.35, 1) if i < heavy else rng.uniform(0.02, 0.3)), 1.0 if i < heavy else rng.uniform(0.15, 0.4))
    t = T(length)
    return x + bp(N(length), 700, 3600) * env(t, 0.1, length * 0.26) * 0.10
save("stones1", rubble(2.2, 22, 6), 0.7)
save("stones2", rubble(1.1, 8, 2), 0.55)
save("stones3", rubble(1.2, 9, 3), 0.55)

# A full cask walked round on its rim.
d = 1.7; t = T(d)
x = lp(N(d), 210) * 2.4 * (0.35 + 0.65 * np.abs(np.sin(2 * np.pi * 1.9 * t)) ** 3) * np.sin(np.pi * t / d) ** 0.6
for at in (0.10, 0.52, 0.93, 1.38):
    q = T(0.22); put(x, at, (np.sin(2 * np.pi * 88 * q) + 0.5 * np.sin(2 * np.pi * 143 * q)) * np.exp(-q / 0.05) + bp(N(0.22), 300, 1500) * np.exp(-q / 0.012) * 0.5, 0.9)
save("cask", x, 0.65)

# A bolt that nobody has drawn for a great many years.
def bolt(d, up):
    t = T(d); x = np.zeros_like(t); at = 0.02
    while at < d - 0.3:
        q = T(0.035); f = 1500 + 700 * up * at / d + rng.uniform(-120, 120)
        put(x, at, (np.sin(2 * np.pi * f * q) * 0.35 + bp(N(0.035), 900, 4200)) * np.exp(-q / 0.006), rng.uniform(0.25, 0.7))
        at += rng.uniform(0.012, 0.05)
    q = T(0.3); put(x, d - 0.3, sum(np.sin(2 * np.pi * f * q) * np.exp(-q / k) * a for f, k, a in [(310, 0.05, 1.6), (742, 0.04, 0.9), (1630, 0.025, 0.5)]) + lp(N(0.3), 300) * np.exp(-q / 0.02) * 2, 1.0)
    return x
save("bolt1", bolt(1.15, 1), 0.55)
save("bolt2", bolt(0.95, -1), 0.55)

# The door itself: low, slow, and not at all like the others in the tower.
d = 3.6; t = T(d)
f = 58 + 16 * np.sin(2 * np.pi * 0.31 * t + 0.4) + 7 * np.sin(2 * np.pi * 1.7 * t) + lp(N(d), 6) * 60
saw = 2 * (np.cumsum(f) / SR % 1) - 1
x = bp(saw, 150, 520) * 1.2 + bp(saw, 620, 980) * 0.5 + lp(saw, 120) * 0.4
x *= (0.45 + 0.55 * np.clip(np.sin(2 * np.pi * 0.62 * t) + 0.3 * np.sin(2 * np.pi * 2.3 * t), 0, 1)) * np.sin(np.pi * np.minimum(1, t / d)) ** 0.5
save("archdoor", x + lp(N(d), 160) * 0.12 * np.sin(np.pi * t / d), 0.5)
t = T(1.6)
save("archshut", np.sin(2 * np.pi * (46 + 30 * np.exp(-t / 0.03)) * t) * np.exp(-t / 0.28) + lp(N(1.6), 240) * np.exp(-t / 0.06) * 2.2 + bp(N(1.6), 400, 1600) * np.exp(-t / 0.02) * 0.4, 0.8)

# The bail of the lantern turning in its ears.
for i in range(3):
    d = 0.34 + 0.07 * i; t = T(d); f = 1180 + 210 * i + 260 * np.sin(np.pi * t / d) * (1 if i != 1 else -1)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * (0.55 + 0.45 * np.sign(np.sin(2 * np.pi * (34 + 9 * i) * t)))
    save(f"bail{i + 1}", bp(s, 700, 3600) * np.sin(np.pi * t / d) ** 2 + bp(N(d), 2000, 5000) * 0.05 * np.sin(np.pi * t / d), 0.22)

# His own breath, two of them, never quite alike.
x = np.zeros(int(7.6 * SR))
for at, inn, hold, exh, g in [(0.15, 1.25, 0.35, 1.65, 1.0), (3.95, 1.1, 0.5, 1.75, 0.9)]:
    t = T(inn); put(x, at, (bp(N(inn), 900, 2900) * 0.6 + bp(N(inn), 2900, 5200) * 0.25) * np.sin(np.pi * t / inn) ** 1.3 * (0.6 + 0.4 * t / inn), 0.62 * g)
    t = T(exh); put(x, at + inn + hold, (bp(N(exh), 420, 1700) + bp(N(exh), 1700, 3600) * 0.3) * np.sin(np.pi * (t / exh) ** 0.62) ** 1.5, g)
save("breathing", x, 0.4)

# One drop, a long way off.
for i in range(2):
    t = T(0.5); f = 640 + 260 * i + 900 * (1 - np.exp(-t / 0.02))
    save(f"drip{i + 1}", np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.035) + bp(N(0.5), 1500, 5000) * np.exp(-t / 0.002) * 0.4, 0.4)

# ------------------------------------------------ what there is instead of silence
def loop_noise(d, shape):
    """Noise with a given spectrum that joins on to itself without a seam."""
    n = int(d * SR); f = np.fft.rfftfreq(n, 1 / SR)
    x = np.fft.irfft(shape(f) * np.exp(2j * np.pi * rng.random(len(f))), n)
    return x / x.std()
def swell(d, turns, phase, lo):
    t = T(d); return lo + (1 - lo) * (0.5 + 0.5 * np.sin(2 * np.pi * turns * t / d + phase)) ** 1.6
bell = lambda f, c, w: np.exp(-((f - c) / w) ** 2)

def raw(name, x, level):
    """Without the fade at the end: these go round. `level`: rms of what a telephone can give, over 350 Hz."""
    hi = sosfilt(butter(4, 350, "high", fs=SR, output="sos"), np.concatenate([x, x]))[len(x):]
    x = x * level / hi.std(); m = np.abs(x).max()
    x = np.tanh(x * 1.1) / 1.1 if m > 0.8 else x
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        sf.write(f.name, x.astype(np.float32), SR)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f.name, "-ac", "1", "-c:a", "libvorbis", "-q:a", "2", os.path.join(OUT, name + ".ogg")], check=True)
    print(name, "peak", round(float(np.abs(x).max()), 2), "rms", round(float(x.std()), 3))

# A very large room with nobody in it. The low notes are for those who can hear them; what a telephone can give is
# nearly all over 350 Hz, so the body of it is there: air going past the mouths of passages, each with its own note.
d = 26.0; t = T(d)
x = loop_noise(d, lambda f: bell(f, 52, 9) + 0.5 * bell(f, 78, 6)) * 0.55 * swell(d, 3, 0.0, 0.55)
for c, w, g, turns, ph in [(118, 7, 0.35, 2, 1.0), (176, 6, 0.32, 3, 2.6), (233, 9, 0.34, 5, 0.4), (331, 12, 0.40, 4, 4.0),
                           (412, 15, 0.50, 3, 5.1), (497, 16, 0.46, 5, 2.0), (623, 22, 0.40, 4, 0.7), (790, 30, 0.26, 7, 3.4), (1040, 42, 0.17, 5, 1.5), (1420, 70, 0.09, 6, 4.4)]:
    x += loop_noise(d, lambda f: bell(f, c, w)) * g * swell(d, turns, ph, 0.12)
x += loop_noise(d, lambda f: (f > 60) * (f / 300 + 0.4) ** -1.1 * (f < 3000)) * 0.42 * swell(d, 2, 3.3, 0.5)
for c, g, ph in [(97, 0.16, 0), (98, 0.16, 1), (147, 0.10, 2), (155, 0.10, 0.5), (311, 0.05, 3), (466, 0.05, 1.7), (493, 0.04, 4)]:  # whole turns to the loop, so that they join too
    x += np.sin(2 * np.pi * round(c * d) / d * t + ph) * g * swell(d, 3 + int(ph), ph, 0.1)
raw("void", x, 0.125)

# The store: the sea come through the ground, a wave every six seconds or so, and the draught in the stair.
d = 24.0
wave = lambda ph: swell(d, 4, ph, 0.08) ** 1.5
x = loop_noise(d, lambda f: (f > 45) * (f < 420) * (f / 90 + 0.6) ** -1.2) * 0.8 * wave(0)
x += loop_noise(d, lambda f: (f > 200) * (f < 1500) * (f / 400 + 0.6) ** -1.6) * 0.75 * wave(-0.7)
for c, w, g, turns, ph in [(430, 20, 0.30, 3, 0.4), (560, 24, 0.24, 5, 2.2), (815, 40, 0.13, 4, 4.0)]:
    x += loop_noise(d, lambda f: bell(f, c, w)) * g * swell(d, turns, ph, 0.1)
x += loop_noise(d, lambda f: (f > 80) * (f < 2600) * (f / 300 + 0.5) ** -1.2) * 0.22
raw("cellar", x, 0.085)

# A long way in, the passages find a note, and lose it.
for i in range(2):
    d = 5.2 + i; t = T(d); u = t / d
    f = (196 + 40 * i) * (1 + 0.16 * np.sin(np.pi * u) - 0.13 * u) * (1 + 0.006 * np.sin(2 * np.pi * 4.1 * t) * u) + lp(N(d), 3) * 40
    p = 2 * np.pi * np.cumsum(f) / SR
    v = sum(np.sin(p * k + k) * g for k, g in [(1, 0.5), (2, 1.0), (3, 0.8), (4, 0.35), (5, 0.18)])
    x = bp(v, 260, 1150) + bp(N(d), 330, 900) * 0.55
    save(f"moan{i + 1}", x * np.sin(np.pi * u ** 0.8) ** 2, 0.42, 2)

# Boots in wet weed: it gives, it squeezes, it lets go.
for i in range(5):
    d = 0.52; t = T(d); r = rng.uniform
    x = lp(N(d), 130 + 14 * i) * env(t, 0.006, 0.045) * 2.2
    a, b = r(420, 620), r(1100, 1700)
    for k in range(9):  # the squeeze, in small wet pops going up
        q = T(0.05); f = a + (b - a) * (k / 9) ** 0.7 * r(0.8, 1.2)
        put(x, 0.03 + 0.017 * k + r(0, 0.012), np.sin(2 * np.pi * (f + 500 * (q / 0.05)) * q) * np.exp(-q / r(0.007, 0.014)), r(0.10, 0.26))
    x += bp(N(d), 500, 1900) * env(np.maximum(t - 0.02, 0), 0.05, 0.05) * 0.55
    q = T(0.16); put(x, r(0.24, 0.29), bp(N(0.16), 700, 2600) * np.sin(np.pi * q / 0.16) ** 2 * (0.5 + 0.5 * np.sin(2 * np.pi * r(38, 60) * q)), r(0.25, 0.42))
    for _ in range(34):  # the blades
        q = T(0.014); put(x, abs(r(0, 0.36)), bp(N(0.014), 2200, 6800) * np.exp(-q / 0.004), r(0.03, 0.15))
    save(f"step_weed{i + 1}", x, 0.6)

# The ground easing itself, a long way in.
for i in range(2):
    d = 4.2; t = T(d)
    x = lp(N(d), 110) * np.sin(np.pi * t / d) ** 2 * 2.4 + bp(N(d), 160, 900) * np.sin(np.pi * t / d) ** 4 * 1.5
    for _ in range(16): put(x, 1.0 + abs(r(0, 2.2)), knock(r(0.02, 0.4)), r(0.10, 0.45))
    save(f"settle{i + 1}", x, 0.45, 2)
# And something soft being drawn along a wall.
for i in range(2):
    d = 1.9 + 0.5 * i; t = T(d); m = np.clip(np.sin(2 * np.pi * (1.3 + 0.3 * i) * t) + 0.35, 0, 1) * np.sin(np.pi * t / d)
    x = bp(N(d), 260, 900) * m + bp(N(d), 900, 2400) * m ** 2 * 0.35
    for _ in range(20): q = T(0.03); put(x, r(0.1, d - 0.2), np.sin(2 * np.pi * r(500, 1500) * q) * np.exp(-q / 0.006), r(0.05, 0.2))
    save(f"drag{i + 1}", x, 0.4, 2)

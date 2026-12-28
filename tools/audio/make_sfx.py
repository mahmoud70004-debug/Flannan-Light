"""Synthesises the story sound effects (numpy/scipy) into public/assets/audio/*.ogg.  Run: python make_sfx.py"""
import os, subprocess, tempfile
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SR = 32000
rng = np.random.default_rng(14)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "audio")
T = lambda s: np.arange(int(s * SR)) / SR
N = lambda s: rng.normal(0, 1, int(s * SR))
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], "band", fs=SR, output="sos"), x)
def lp(x, f, o=2): return sosfilt(butter(o, f, fs=SR, output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)
def env(t, a, d): return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / d)
def put(dst, at, x, g=1.0):
    i = int(at * SR); n = min(len(x), len(dst) - i)
    if n > 0: dst[i:i + n] += x[:n] * g
def loop(x, fade=1.0):
    n = int(fade * SR); y = x[:-n].copy(); w = np.linspace(0, 1, n)
    y[:n] = y[:n] * np.sqrt(w) + x[-n:] * np.sqrt(1 - w); return y
def save(name, x, peak, q=3):
    x = x / max(np.abs(x).max(), 1e-9) * peak
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        sf.write(f.name, x.astype(np.float32), SR)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f.name, "-ac", "1", "-c:a", "libvorbis", "-q:a", str(q),
                        os.path.join(OUT, name + ".ogg")], check=True)
    print(name, round(len(x) / SR, 2))

# A bare foot on stone: a soft wet slap, almost no low end. Three takes.
for i in range(3):
    t = T(0.2)
    x = lp(N(0.2), 210) * env(t, 0.003, 0.028) * 2.2 + bp(N(0.2), 700, 2600) * env(t, 0.002, 0.014) * 0.9
    x += bp(N(0.2), 1500, 4200) * env(np.maximum(0, t - 0.035), 0.004, 0.02) * (t > 0.035) * 0.35
    save(f"step_bare{i + 1}", x, 0.75)

# Boots on flagstone.
for i in range(3):
    t = T(0.22)
    x = lp(N(0.22), 260 + 40 * i) * env(t, 0.002, 0.03) * 2 + bp(N(0.22), 1200, 5200) * env(t, 0.001, 0.012) * 0.8
    g = np.zeros_like(t); put(g, 0.05 + 0.012 * i, bp(N(0.1), 900, 3500) * env(T(0.1), 0.004, 0.02), 0.4)
    save(f"step_stone{i + 1}", x + g, 0.7)

# Three slow knocks on an oak door.
x = np.zeros(int(2.9 * SR))
for at, g in [(0.05, 1.0), (0.82, 0.94), (1.66, 1.05)]:
    t = T(0.6)
    k = sum(np.sin(2 * np.pi * f * t) * np.exp(-t / d) * a for f, d, a in [(92, 0.09, 1), (171, 0.06, 0.6), (318, 0.035, 0.35), (640, 0.02, 0.2)])
    k += bp(N(0.6), 500, 3000) * np.exp(-t / 0.008) * 0.5
    put(x, at, k, g)
save("knock", x, 0.9)

# The foghorn on the gallery: reed pair with a grunt at the end.
t = T(5.2)
f0 = 98 * (1 - 0.015 * np.exp(-t / 0.3)); f0 = np.where(t > 3.9, 98 - (t - 3.9) * 26, f0)
ph = 2 * np.pi * np.cumsum(f0) / SR
s = sum(np.sin(ph * h) / h ** 0.8 for h in range(1, 12)) + 0.6 * sum(np.sin(ph * h * 1.006) / h for h in range(1, 9))
s = np.tanh(s * 0.7) * np.minimum(1, t / 0.12) * np.where(t > 4.3, np.exp(-(t - 4.3) / 0.12), 1)
echo = np.zeros(int(9 * SR)); put(echo, 0, s); put(echo, 1.4, lp(s, 500), 0.22); put(echo, 2.9, lp(s, 300), 0.12)
save("foghorn", echo, 0.85)
save("foghorn_far", lp(echo, 260), 0.6)

# Match, then the burner catching.
t = T(1.9); x = np.zeros_like(t)
put(x, 0.05, hp(N(0.35), 1800) * env(T(0.35), 0.02, 0.09), 1.0)
put(x, 0.12, bp(N(0.9), 400, 2400) * env(T(0.9), 0.05, 0.22), 0.7)
put(x, 0.85, lp(N(1.0), 190) * env(T(1.0), 0.07, 0.26), 4.2)
save("lamp_light", x, 0.8)
# The lamp dying: the flame flutters and gulps.
t = T(1.6); fl = 0.5 + 0.5 * np.sign(np.sin(2 * np.pi * (9 + 6 * t) * t))
save("lamp_out", (lp(N(1.6), 320) * 3 * lp(fl, 30) + bp(N(1.6), 500, 1800) * 0.3) * np.exp(-t / 0.5), 0.7)

# Ratchet clack for winding.
t = T(0.16); x = np.zeros_like(t)
for at, g in [(0.0, 1), (0.045, 0.55)]:
    q = T(0.1); put(x, at, sum(np.sin(2 * np.pi * f * q) * np.exp(-q / d) for f, d in [(1240, 0.012), (2310, 0.008), (430, 0.02)]) + hp(N(0.1), 2500) * np.exp(-q / 0.003), g)
save("ratchet", x, 0.6)

# Cloth squeaking on wet glass.
for i in range(2):
    d = 0.55; t = T(d); f = 1150 + 260 * i + 420 * np.sin(np.pi * t / d)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * (0.5 + 0.5 * np.sin(2 * np.pi * 47 * t)) * 0.13 * np.sin(np.pi * t / d) ** 2
    save(f"glass{i + 1}", x + bp(N(d), 900, 4200) * np.sin(np.pi * t / d) * 0.25, 0.4)

# Pen on paper, a short loopable scratch.
x = np.zeros(int(2.4 * SR)); at = 0.0
while at < 2.2:
    d = rng.uniform(0.05, 0.14); q = T(d); put(x, at, bp(N(d), 2200, 6500) * np.sin(np.pi * q / d) ** 0.6, rng.uniform(0.4, 1)); at += d + rng.uniform(0.01, 0.06)
save("pen", x, 0.32)

# Shutter lamp.
t = T(0.09); save("shutter", bp(N(0.09), 900, 5000) * np.exp(-t / 0.008) + np.sin(2 * np.pi * 210 * t) * np.exp(-t / 0.015), 0.5)

# Timber settling / a stair tread taking weight.
for i in range(2):
    d = 1.1; t = T(d); f = (150 + 60 * i) * (1 + 0.5 * t / d); saw = 2 * ((np.cumsum(f) / SR) % 1) - 1
    grains = (rng.random(len(t)) < 0.006 * np.sin(np.pi * t / d)) * rng.uniform(0.3, 1, len(t))
    save(f"creak{i + 1}", bp(np.convolve(grains, np.exp(-np.arange(300) / 40), "same") + saw * 0.05 * np.sin(np.pi * t / d) ** 2, 260, 2400), 0.55)

# Dread: a bed so low it is felt more than heard. Beating sines, a breath of air, nothing musical.
t = T(19)
x = np.sin(2 * np.pi * 41 * t) + 0.8 * np.sin(2 * np.pi * 41.31 * t) + 0.55 * np.sin(2 * np.pi * 58.2 * t + np.sin(2 * np.pi * 0.07 * t) * 2)
x += lp(N(19), 120) * 5 * (0.6 + 0.4 * np.sin(2 * np.pi * 0.11 * t)) + bp(N(19), 210, 260, 3) * 1.2 * (0.5 + 0.5 * np.sin(2 * np.pi * 0.053 * t)) ** 3
save("dread", loop(np.tanh(x * 0.35), 2.5), 0.7, 2)

# Tone of a sealed stone room, for when the weather is taken away.
save("room", loop(lp(N(10), 160) * 2 + bp(N(10), 300, 900) * 0.12, 1.5), 0.25, 1)

# One long breath in, close to the ear.
t = T(1.7); save("breath", (bp(N(1.7), 500, 1900) + 0.4 * bp(N(1.7), 2300, 4200)) * np.sin(np.pi * np.minimum(1, t / 1.7)) ** 1.6, 0.35)

# Oars and hull for the crossing.
x = np.zeros(int(9.6 * SR))
for i, at in enumerate(np.arange(0.2, 9.0, 2.35)):
    q = T(0.7); put(x, at, bp(N(0.7), 300, 2200) * env(q, 0.06, 0.16), 1.0); put(x, at + 0.95, bp(N(0.6), 500, 3000) * env(T(0.6), 0.03, 0.1), 0.5)
    g = T(0.35); put(x, at - 0.12, np.sin(2 * np.pi * (180 + 25 * (i % 2)) * g + 5 * np.sin(2 * np.pi * 31 * g)) * np.sin(np.pi * g / 0.35) ** 2, 0.16)
save("oars", loop(x + lp(N(9.6), 300) * 0.5, 0.8), 0.5, 2)

# Needle down and the cylinder's own noise.
x = bp(N(8), 500, 4500) * 0.16; x += lp((rng.random(len(x)) < 9 / SR) * rng.uniform(-3, 3, len(x)), 3600); x *= 1 + 0.25 * np.sin(2 * np.pi * 2.2 * T(8))
save("cylinder_noise", loop(x, 0.8), 0.28, 1)

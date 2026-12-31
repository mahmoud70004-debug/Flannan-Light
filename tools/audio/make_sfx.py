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
RECORDED = ('void', 'sea', 'cellar', 'wind', 'rain', 'oars', 'archdoor', 'archshut', 'door_close', 'crackle')  # now from make_recorded.py
RECORDED_SETS = ('stones', 'cask', 'bolt', 'creak', 'drip', 'step_wood', 'step_stone', 'step_gravel')
def save(name, x, peak, q=3):
    if name in RECORDED or name.startswith(RECORDED_SETS): return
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

# --- Work done by hand ---------------------------------------------------------------------------------------
rng = np.random.default_rng(1899)

# The clock's escapement, heard through a cabinet: two unequal wooden ticks, no ring.
t = T(0.11); x = np.zeros(int(0.9 * SR))
for at, g, f in [(0.0, 1.0, 620), (0.45, 0.72, 540)]:
    q = T(0.11)
    put(x, at, (np.sin(2 * np.pi * f * q) * np.exp(-q / 0.007) + 0.7 * np.sin(2 * np.pi * f * 2.76 * q) * np.exp(-q / 0.004)
                + bp(N(0.11), 1100, 4200) * np.exp(-q / 0.003) * 0.9 + lp(N(0.11), 240) * np.exp(-q / 0.012) * 1.6), g)
save("tick", x, 0.5)

# A wet rag dragged over glass: friction noise that swells and thins, with the faintest squeak in it.
d = 3.0; t = T(d); push = 0.55 + 0.45 * np.sin(2 * np.pi * 1.33 * t) ** 2
x = bp(N(d), 380, 2100) * push + bp(N(d), 2400, 5200) * 0.22 * push
f = 760 + 130 * np.sin(2 * np.pi * 0.67 * t) + 40 * lp(N(d), 9) / 0.02 * 0.02
x += np.sin(2 * np.pi * np.cumsum(f) / SR) * lp(np.abs(N(d)), 12) * 0.05 * push
save("wiping", loop(x, 0.4), 0.4, 2)

# Chalk on slate: dry, grainy, close.
d = 2.0; t = T(d); grain = (rng.random(len(t)) < 0.018) * rng.uniform(0.2, 1, len(t))
x = bp(np.convolve(grain, np.exp(-np.arange(60) / 9), "same") * N(d), 1300, 6200) + bp(N(d), 1800, 5200) * 0.12
x += lp(N(d), 300) * 0.5
save("chalk", loop(x, 0.3), 0.42, 2)

# A match that takes: scrape, spit, then the small flame settling.
t = T(1.5); x = np.zeros_like(t)
put(x, 0.0, bp(N(0.2), 1500, 6000) * np.minimum(1, T(0.2) / 0.03) * np.exp(-T(0.2) / 0.09), 0.8)
put(x, 0.13, hp(N(0.6), 1200) * env(T(0.6), 0.012, 0.075), 1.4)
put(x, 0.14, bp(N(1.3), 260, 1700) * env(T(1.3), 0.05, 0.3), 0.9)
save("match", x, 0.7)
# And one that does not.
t = T(0.42); x = bp(N(0.42), 1500, 5600) * np.minimum(1, t / 0.03) * np.exp(-t / 0.07)
put(x, 0.16, bp(N(0.05), 900, 5200) * np.exp(-T(0.05) / 0.004), 1.6)
save("match_dud", x, 0.5)
# The burner taking the flame: a soft heavy breath of air, and a low steady roar dying down to nothing.
t = T(2.8); x = lp(N(2.8), 170, 3) * env(t, 0.12, 0.5) * 5 + bp(N(2.8), 220, 900) * env(t, 0.1, 0.42) * 0.8
save("burner", x, 0.8)

# A knuckle on a brass case with a glass front.
t = T(0.3); x = sum(np.sin(2 * np.pi * f * t) * np.exp(-t / d) * a for f, d, a in [(410, 0.018, 1), (1130, 0.026, 0.45), (2870, 0.02, 0.16)])
save("tap_glass", x + bp(N(0.3), 700, 3800) * np.exp(-t / 0.004) * 0.9, 0.55)
# Ice breaking off iron.
t = T(0.5); x = bp(N(0.5), 1800, 7000) * np.exp(-t / 0.02) + np.sin(2 * np.pi * 330 * t) * np.exp(-t / 0.03) * 0.8
for _ in range(9): put(x, rng.uniform(0.04, 0.36), hp(N(0.06), 3200) * np.exp(-T(0.06) / 0.006), rng.uniform(0.15, 0.5))
save("ice", x, 0.55)
# A weight set down on boards: the chair.
t = T(0.5); x = lp(N(0.5), 130) * np.exp(-t / 0.05) * 4 + np.sin(2 * np.pi * 88 * t) * np.exp(-t / 0.05)
for at, g in [(0.0, 1), (0.07, 0.5), (0.11, 0.35)]: put(x, at, bp(N(0.1), 300, 1800) * np.exp(-T(0.1) / 0.01), g)
save("set_down", x, 0.7)
# Oil going into the tank: the one recorded glug, laid over itself at different speeds so it never repeats.
glug, gsr = sf.read(os.path.join(OUT, "oil.ogg")); glug = glug if glug.ndim == 1 else glug.mean(1)
x = np.zeros(int(4.6 * SR)); at = 0.0
while at < 4.0:
    k = rng.uniform(0.86, 1.18); n = int(len(glug) * SR / gsr / k); g = np.interp(np.linspace(0, len(glug) - 1, n), np.arange(len(glug)), glug)
    w = np.minimum(1, np.minimum(np.arange(n), np.arange(n)[::-1]) / (0.06 * SR)); put(x, at, g * w, rng.uniform(0.7, 1)); at += n / SR * rng.uniform(0.5, 0.75)
save("pouring", loop(x[: int(4.1 * SR)], 0.5), 0.6, 2)

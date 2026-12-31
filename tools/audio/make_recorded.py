"""Cuts the recorded sounds out of their sources into public/assets/audio/*.ogg.  Run: python make_recorded.py [cache dir]

Every source is a CC0 recording on freesound.org (see docs/SOUNDS.md); they are fetched once into the cache directory.
Needs numpy and ffmpeg.  Levels: a footfall is set by its loudest twentieth of a second, a bed by its whole length."""
import os, subprocess, sys, tempfile
import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "assets", "audio")
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "freesound")
# sound id: uploader id
SRC = {543685: 9250976, 521590: 9395330, 521587: 9395330, 530589: 9250976, 548384: 9250976, 738784: 13230621, 567701: 9250976,
       576108: 4838691, 690010: 13350855, 810894: 13973196, 580843: 1834147, 764798: 6998158, 455852: 612689, 870437: 6473503,
       872999: 19205925, 787804: 599296, 578491: 6911631, 191814: 1868374, 389434: 5103176, 389435: 5103176, 648860: 8860118,
       376710: 182472, 202519: 1442200, 669487: 13504080, 509323: 1934171, 818888: 15684938}
made = {}

def take(i, a=0.0, b=None, af=None):
    p = os.path.join(RAW, f"{i}.ogg")
    if not os.path.exists(p):
        os.makedirs(RAW, exist_ok=True)
        subprocess.run(["curl", "-sf", "-m", "90", "-o", p, f"https://cdn.freesound.org/previews/{i // 1000}/{i}_{SRC[i]}-hq.ogg"], check=True)
    cmd = ["ffmpeg", "-v", "error", "-i", p, "-ac", "1", "-ar", str(SR)] + (["-af", af] if af else []) + ["-f", "f32le", "-"]
    x = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).astype(np.float64)
    return x[int(a * SR):None if b is None else int(b * SR)].copy()

def af(x, chain):
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ac", "1", "-ar", str(SR), "-i", "-", "-af", chain, "-f", "f32le", "-"],
                       input=x.astype(np.float32).tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(r, np.float32).astype(np.float64)

def ends(x, a=0.003, b=0.05):
    n, m = int(a * SR), int(b * SR)
    x[:n] *= np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m) ** 2
    return x

def loudest(x, w=0.05):
    n = int(w * SR); c = np.cumsum(np.concatenate([[0], x * x]))
    return np.sqrt(max((c[n:] - c[:-n]).max() / n, 1e-12)) if len(x) > n else np.sqrt((x * x).mean())

def limit(x, top=0.9):
    """Rounds off what stands above the rest, so that a click does not decide how loud the whole may be."""
    k = top * 0.7; a = np.abs(x); return np.where(a <= k, x, np.sign(x) * (k + (top - k) * np.tanh((a - k) / (top - k))))

def level(x, db, whole=False):
    r = np.sqrt((x * x).mean()) if whole else loudest(x)
    return limit(x * 10 ** (db / 20) / r)

def save(name, x, q=4):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ac", "1", "-ar", str(SR), "-i", "-", "-c:a", "libvorbis", "-q:a", str(q),
                        os.path.join(OUT, name + ".ogg")], input=x.astype(np.float32).tobytes(), check=True)
    made[name] = x
    print(f"{name:13s} {len(x) / SR:5.2f}s peak {np.abs(x).max():.2f} rms {20 * np.log10(np.sqrt((x * x).mean())):.1f}")

def hits(x, n, gap=0.45, rise=14.0):
    """Where the footfalls begin."""
    w = int(0.005 * SR); e = 10 * np.log10((x[:len(x) // w * w].reshape(-1, w) ** 2).mean(1) + 1e-9)
    top = np.percentile(e, 97); at, last = [], -1e9
    for i in range(2, len(e)):
        if e[i] > top - 16 and e[i] > e[max(0, i - 12):i - 1].min() + rise and (i - last) * w / SR > gap:
            at.append(max(0, i * w - int(0.006 * SR))); last = i
    return at[:n]

def steps(name, src, n, length, db=-13.0, chain="highpass=f=55", span=(0, None), gap=0.45):
    x = take(src, *span, af=chain); at = hits(x, n, gap)
    for k, i in enumerate(at):
        nxt = at[k + 1] - int(0.02 * SR) if k + 1 < len(at) else len(x)
        save(f"{name}{k + 1}", level(ends(x[i:min(i + int(length * SR), nxt)].copy(), 0.002, 0.09), db))
    print(name, len(at))

def lay(length, *parts):
    x = np.zeros(int(length * SR))
    for at, y, g in parts:
        i = int(at * SR); m = min(len(y), len(x) - i); x[i:i + m] += y[:m] * g
    return x

def bed(name, x, db, over=2.5, q=3):
    """Joined end to beginning, with one laid over the other."""
    n = int(over * SR); f = np.sin(np.linspace(0, np.pi / 2, n))
    y = x[:-n].copy(); y[:n] = y[:n] * f + x[-n:] * f[::-1]
    save(name, level(y, db, True), q)

def even(x, w=3.0, k=0.6):
    """Takes some of the long rise and fall out of a bed, so that no wave stands far over the rest."""
    n = int(w * SR); p = np.convolve(np.pad(x * x, (n // 2, n - n // 2 - 1), "edge")[::64], np.ones(n // 64) / (n // 64), "valid")
    g = np.interp(np.arange(len(x)), np.linspace(0, len(x), len(p)), np.sqrt(p + 1e-9))
    return x * (np.median(g) / g) ** k

# --- his boots
steps("step_wood", 543685, 8, 0.42, span=(0, 13.4), chain="highpass=f=60,equalizer=f=110:t=q:w=1:g=-6")
steps("step_stone", 521590, 6, 0.36)
steps("step_gravel", 530589, 8, 0.46, chain="highpass=f=70")
steps("step_grass", 521587, 6, 0.42, chain="highpass=f=60")
steps("step_mud", 548384, 10, 0.5, chain="highpass=f=60,equalizer=f=260:t=q:w=0.8:g=5,lowpass=f=7500")

# --- the wall of dry stones: each is dragged out, and set down
drag, drop, fall = take(738784, af="highpass=f=45"), take(567701, af="highpass=f=45"), take(576108)
N = lambda x: x / loudest(x)
for k, (a, b, d) in enumerate([(4.15, 5.65, 1.9), (8.0, 9.15, 0.05), (11.15, 12.7, 3.3), (16.0, 17.35, 5.1), (22.0, 23.35, 6.6)]):
    pull = ends(drag[int(a * SR):int(b * SR)].copy(), 0.03, 0.12); L = b - a
    thud = N(ends(drop[int(d * SR):int((d + 0.7) * SR)].copy(), 0.002, 0.2))
    low = af(thud, "lowpass=f=240,asetrate=30870,aresample=44100")
    save(f"stones{k + 1}", level(lay(L + 0.75, (0, N(pull), 0.8), (L - 0.12, thud, 0.9), (L - 0.12, N(low), 0.7)), -11))
save("rubble", level(ends(lay(3.0, (0, N(drag[int(16.0 * SR):int(17.35 * SR)]), 0.7), (0.5, N(fall), 0.8), (0.75, N(drop[int(9.9 * SR):int(12.2 * SR)]), 0.8)), 0.01, 0.4), -10))

# --- a full cask: walked round on its rim over stone, then let down
crate, roll, thump = take(690010, af="highpass=f=45"), take(810894, af="highpass=f=45,lowpass=f=900"), take(580843, af="highpass=f=45,lowpass=f=2600")
for k, (a, r, t) in enumerate([(0.05, 1.0, 0.4), (1.95, 8.0, 4.25)]):
    L = 1.75
    x = lay(2.4, (0, N(ends(crate[int(a * SR):int((a + L) * SR)].copy(), 0.05, 0.1)), 0.8), (0.05, N(ends(roll[int(r * SR):int((r + L) * SR)].copy(), 0.1, 0.15)), 0.45),
            (L - 0.1, N(ends(thump[int(t * SR):int((t + 0.7) * SR)].copy(), 0.002, 0.3)), 0.85))
    save(f"cask{k + 1}", level(ends(x, 0.02, 0.1), -10))

# --- the doors of the tower
latch, plain, cot = take(872999, af="highpass=f=60"), take(764798, af="highpass=f=70,lowpass=f=5200"), take(870437, af="highpass=f=50")
save("door_open", level(ends(lay(2.0, (0, N(latch[int(0.03 * SR):int(0.6 * SR)]), 0.8), (0.3, N(ends(plain[int(1.0 * SR):int(2.6 * SR)].copy(), 0.25, 0.5)), 0.28)), 0.003, 0.2), -13))
save("door_close", level(ends(cot[int(4.02 * SR):int(5.1 * SR)].copy(), 0.004, 0.3), -11))
old = take(455852, af="highpass=f=80,lowpass=f=5200")
save("creak1", level(ends(old[int(0.7 * SR):int(2.5 * SR)].copy(), 0.2, 0.4), -16))
save("creak2", level(ends(old[int(4.6 * SR):int(6.5 * SR)].copy(), 0.2, 0.4), -16))

# --- the old door: iron, a ton of oak, and the floor under it
hinge, grind, slam = take(787804, af="highpass=f=45,lowpass=f=6000"), take(578491, af="highpass=f=45,lowpass=f=1400"), take(191814, af="highpass=f=40")
save("archdoor", level(ends(lay(4.2, (0, N(ends(hinge[int(2.4 * SR):int(6.5 * SR)].copy(), 0.35, 0.7)), 0.75), (0, N(ends(grind[int(1.0 * SR):int(5.0 * SR)].copy(), 0.2, 0.6)), 0.5)), 0.02, 0.2), -11))
boom = ends(slam[int(12.62 * SR):int(14.6 * SR)].copy(), 0.003, 0.7)
save("archshut", level(lay(2.4, (0, N(boom), 1.0), (0.01, N(af(boom, "lowpass=f=300,asetrate=26460,aresample=44100")), 0.6)), -8))
b1, b2 = take(389434, af="highpass=f=70"), take(389435, af="highpass=f=70")
cut = lambda x, a, b: N(ends(x[int(a * SR):int(b * SR)].copy(), 0.01, 0.08))
save("bolt1", level(lay(1.25, (0, cut(b1, 0.66, 1.4), 0.7), (0.66, cut(b1, 2.23, 2.8), 1.0)), -11))
save("bolt2", level(lay(1.25, (0, cut(b2, 1.45, 2.05), 0.7), (0.56, cut(b2, 0.3, 0.9), 1.0)), -11))

# --- what goes on by itself
bed("sea", even(take(648860, 4, 46.5, "highpass=f=70,lowpass=f=9000")), -24)
bed("cellar", even(take(376710, 20, 58, "highpass=f=75,lowpass=f=1500,equalizer=f=420:t=q:w=0.9:g=5")), -23)
bed("wind", even(take(202519, 10, 48, "highpass=f=110,lowpass=f=5000,equalizer=f=500:t=q:w=0.8:g=3"), k=0.4), -24)
bed("rain", take(669487, 4, 30, "highpass=f=150"), -26)
bed("oars", even(take(509323, 6, 30, "highpass=f=80"), k=0.4), -24)
drip = take(818888, af="highpass=f=200"); e = hits(drip, 40, 0.3, 12)
e = sorted(e, key=lambda i: -np.abs(drip[i:i + 6000]).max())[:4]
for k, i in enumerate(e): save(f"drip{k + 1}", level(ends(drip[i:i + int(0.55 * SR)].copy(), 0.002, 0.2), -17))

# --- the emptiness: "Darkest Void Ambience" by Alex Jauk, chosen by the author of the game. Its own file is not kept here;
# put it in the cache directory as void.mp3 to make this again. It is very low and very quiet: it is brought up, and a
# little of its own overtones is added, or a telephone would give none of it.
src = os.path.join(RAW, "void.mp3")
if os.path.exists(src):
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-ac", "2", "-ar", str(SR), "-af", "highpass=f=38,lowpass=f=2600", "-f", "f32le", "-"], capture_output=True, check=True)
    v = np.frombuffer(r.stdout, np.float32).astype(np.float64).reshape(-1, 2)
    v = v[int(1.5 * SR):-int(1.5 * SR)]; v = v / np.sqrt((v * v).mean())
    over = np.stack([af(np.tanh(1.1 * v[:, c] + 0.35), "highpass=f=230,highpass=f=230,lowpass=f=900") for c in (0, 1)], 1)
    v = v + over / np.sqrt((over * over).mean()) * 0.42
    n = 3 * SR; f = np.sin(np.linspace(0, np.pi / 2, n))[:, None]
    y = v[:-n].copy(); y[:n] = y[:n] * f + v[-n:] * f[::-1]
    y = limit(y * 10 ** (-17 / 20) / np.sqrt((y * y).mean()))
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", "-", "-c:a", "libvorbis", "-q:a", "3",
                    os.path.join(OUT, "void.ogg")], input=y.astype(np.float32).tobytes(), check=True)
    print("void", round(len(y) / SR, 1), "s peak", round(np.abs(y).max(), 2))

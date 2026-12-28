"""Records every line in src/game/story/voiceLines.json with Kokoro TTS and writes public/assets/audio/vo_<id>.ogg.

    pip install kokoro-onnx soundfile scipy
    python make_voices.py <kokoro-v1.0.onnx> <voices-v1.0.bin> [id ...]

One voice for Martin everywhere (boat, visits, cylinder), so he never changes between scenes.
"..." and sentence ends become real silences; every chunk gets a slightly different pace.
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro
from scipy.signal import butter, sosfilt

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "public", "assets", "audio")
LINES = json.load(open(os.path.join(ROOT, "src", "game", "story", "voiceLines.json")))
k = Kokoro(sys.argv[1], sys.argv[2])
only = set(sys.argv[3:])
VOICE = k.get_voice_style("bm_george") * 0.65 + k.get_voice_style("bm_lewis") * 0.35
rng = np.random.default_rng(1900)


def trim(a):
    on = np.where(np.abs(a) > 0.008)[0]
    return a[max(0, on[0] - 300): on[-1] + 1400] if len(on) else a


def cylinder(x, sr):
    """An Edison cylinder: narrow band, slow warble, surface crackle, a worn horn."""
    n = np.arange(len(x))
    warp = n + 26 * np.sin(2 * np.pi * 2.1 * n / sr) + 9 * np.sin(2 * np.pi * 6.3 * n / sr)
    x = np.interp(warp, n, x)
    x = sosfilt(butter(4, [330, 2700], "band", fs=sr, output="sos"), x)
    x = np.tanh(x / max(np.abs(x).max(), 1e-6) * 2.6)
    x += 0.35 * sosfilt(butter(2, [850, 1250], "band", fs=sr, output="sos"), x)
    hiss = sosfilt(butter(2, [700, 5200], "band", fs=sr, output="sos"), rng.normal(0, 1, len(x))) * 0.035
    clicks = (rng.random(len(x)) < 11 / sr) * rng.uniform(-0.45, 0.45, len(x))
    clicks = sosfilt(butter(2, 3800, fs=sr, output="sos"), clicks)
    return x * 0.6 + hiss + clicks


for name, line in LINES.items():
    if only and name not in only:
        continue
    speed = line.get("speed", 0.92)
    parts = [p for p in re.split(r"(\.\.\.|(?<=[.?!])\s+)", line["text"]) if p]
    chunks = []
    for p in parts:
        if p == "...":
            chunks.append("long")
        elif not p.strip():
            chunks.append("short")
        elif re.search(r"\w", p):
            a, sr = k.create(p.strip(), voice=VOICE, speed=speed * rng.uniform(0.97, 1.03), lang="en-gb")
            chunks.append(trim(a))
    slow = 1.0 / max(speed, 0.5)
    out = [np.zeros(int(sr * 0.08))]
    for c in chunks:
        if isinstance(c, str):
            out.append(np.zeros(int(sr * (0.62 if c == "long" else 0.3) * slow)))
        else:
            out.append(c)
    x = np.concatenate(out + [np.zeros(int(sr * 0.15))])
    x = x / max(np.abs(x).max(), 1e-6) * 0.86
    if line.get("fx") == "cylinder":
        x = cylinder(x, sr)
        x = x / np.abs(x).max() * 0.8
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        sf.write(f.name, x.astype(np.float32), sr)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f.name, "-ac", "1", "-c:a", "libvorbis", "-q:a", "3",
                        os.path.join(OUT, f"vo_{name}.ogg")], check=True)
    print(name, round(len(x) / sr, 2))

# The game times its subtitles from these.
durations = {}
for name in LINES:
    p = os.path.join(OUT, f"vo_{name}.ogg")
    if os.path.exists(p):
        durations[name] = round(sf.info(p).duration, 2)
json.dump(durations, open(os.path.join(ROOT, "src", "game", "story", "voiceDurations.json"), "w"), indent=1)

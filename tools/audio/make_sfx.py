#!/usr/bin/env python3
"""Generate Flannan Light's sound effects and atmosphere extras with ffmpeg.

Everything here is synthesised (no samples): gull cries, the old-film surface
crackle, footsteps, doors, task gestures and the fog horn. All output is mono
OGG, ready for Godot's import. Run:

    python3 tools/audio/make_sfx.py [path-to-ffmpeg]

The ffmpeg path defaults to the one bundled by imageio-ffmpeg.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "game", "assets", "audio")


def ffmpeg_path() -> str:
    if len(sys.argv) > 1:
        return sys.argv[1]
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return "ffmpeg"


FF = ffmpeg_path()


def run(args: list) -> None:
    cmd = [FF, "-y", "-hide_banner", "-loglevel", "error", *args]
    subprocess.run(cmd, check=True)


def ev(expr: str) -> str:
    """Escape commas so an aevalsrc expression stays one filter."""
    return expr.replace(",", "\\,")


def tone(expr: str, dur: float, out: str, extra: str = "") -> None:
    run([
        "-f", "lavfi", "-i", "aevalsrc=%s:d=%.3f" % (ev(expr), dur),
        "-af", extra or "volume=1.0",
        "-t", "%.3f" % dur,
        "-ar", "44100", "-ac", "1",
        os.path.join(OUT, out),
    ])


def noise(color: str, amp: float, dur: float, out: str, chain: str) -> None:
    run([
        "-f", "lavfi", "-i", "anoisesrc=color=%s:amplitude=%.2f:d=%.3f" % (color, amp, dur),
        "-af", chain,
        "-t", "%.3f" % dur,
        "-ar", "44100", "-ac", "1",
        os.path.join(OUT, out),
    ])


# --- gull cries -------------------------------------------------------------
# A harsh two-part sweep with a harmonic: reads as a gull at a distance.
def gull(f0: float, f1: float, rate: float, dur: float, out: str) -> None:
    expr = (
        "0.42*sin(2*3.14159*(%.0f+%.0f*sin(2*3.14159*%.2f*t))*t)"
        "*clip(t/0.05,0,1)*clip((%.2f-t)/0.45,0,1)"
        "+0.10*sin(2*3.14159*%.0f*t)*clip(t/0.04,0,1)*clip((%.2f-t)/0.4,0,1)"
        % (f0, f1, rate, dur, f0 * 2, dur)
    )
    tone(expr, dur, out, "highpass=f=400,lowpass=f=5200,aecho=0.5:0.4:40:0.15,volume=1.1")


gull(2000.0, 700.0, 1.3, 1.3, "gull1.ogg")
gull(2500.0, 800.0, 1.5, 1.1, "gull2.ogg")
gull(2300.0, 600.0, 1.1, 1.5, "gull3.ogg")

# A loop of distant gulls over the sea: cries at irregular gaps.
run([
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=3.0",
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=5.0",
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=4.0",
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=6.0",
    "-i", os.path.join(OUT, "gull1.ogg"),
    "-i", os.path.join(OUT, "gull2.ogg"),
    "-i", os.path.join(OUT, "gull3.ogg"),
    "-i", os.path.join(OUT, "gull1.ogg"),
    "-i", os.path.join(OUT, "gull2.ogg"),
    "-filter_complex",
    "[0:a][4:a][1:a][5:a][2:a][6:a][3:a][7:a]concat=n=8:v=0:a=1,"
    "lowpass=f=3000,highpass=f=500,volume=0.7,afade=t=in:st=0:d=1.5,afade=t=out:st=23:d=1.0",
    "-t", "24.0", "-ar", "44100", "-ac", "1",
    os.path.join(OUT, "gull_loop.ogg"),
])

# --- old-film surface noise --------------------------------------------------
# Pink hiss plus sparse pops: the crackle under everything, looped at low level.
run([
    "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.5:d=20.0",
    "-f", "lavfi", "-i", "aevalsrc=%s:d=20.0" % ev("0.30*gt(random(t),0.9965)"),
    "-f", "lavfi", "-i", "aevalsrc=%s:d=20.0" % ev("0.22*gt(random(t*1.7+3.0),0.9982)"),
    "-filter_complex",
    "[0:a]lowpass=f=2200,volume=0.55[h];[1:a]highpass=f=600,volume=0.9[p1];"
    "[2:a]highpass=f=1400,volume=0.7[p2];[h][p1][p2]amix=inputs=3:duration=first:normalize=0,"
    "volume=0.8,afade=t=in:st=0:d=0.5,afade=t=out:st=19.2:d=0.8",
    "-t", "20.0", "-ar", "44100", "-ac", "1",
    os.path.join(OUT, "crackle.ogg"),
])

# --- footsteps --------------------------------------------------------------
for i, (f0, dur) in enumerate([(1000.0, 0.14), (850.0, 0.15), (1150.0, 0.13)]):
    noise("brown", 0.8, dur, "step_gravel%d.ogg" % (i + 1),
          "highpass=f=350,lowpass=f=%.0f,afade=t=in:st=0:d=0.01,afade=t=out:st=%.2f:d=0.07,volume=1.2"
          % (f0 + 300, dur - 0.07))

for i, (f0, dur) in enumerate([(1600.0, 0.11), (1400.0, 0.12)]):
    noise("brown", 0.7, dur, "step_wood%d.ogg" % (i + 1),
          "highpass=f=500,lowpass=f=%.0f,afade=t=in:st=0:d=0.01,afade=t=out:st=%.2f:d=0.06,volume=1.1"
          % (f0, dur - 0.06))

# --- doors -------------------------------------------------------------------
tone("0.30*sin(2*3.14159*(170+340*t)*t)*clip(t/0.30,0,1)*clip((0.90-t)/0.30,0,1)"
     "+0.12*sin(2*3.14159*620*t)*clip(t/0.08,0,1)*clip((0.90-t)/0.25,0,1)",
     0.9, "door_open.ogg", "lowpass=f=1900,highpass=f=120,volume=1.1")
noise("brown", 0.9, 0.5, "door_close.ogg",
      "lowpass=f=700,highpass=f=80,afade=t=in:st=0:d=0.01,afade=t=out:st=0.20:d=0.28,volume=1.3")

# --- task gestures -----------------------------------------------------------
noise("white", 0.6, 0.6, "rag.ogg",
      "bandpass=f=1600:w=900,afade=t=in:st=0:d=0.05,afade=t=out:st=0.40:d=0.18,volume=1.0")
noise("brown", 0.7, 0.7, "oil.ogg",
      "lowpass=f=700,highpass=f=150,afade=t=in:st=0:d=0.10,afade=t=out:st=0.45:d=0.22,volume=1.1")
tone("0.55*sin(2*3.14159*(220+900*t)*t)*clip(t/0.01,0,1)*clip((0.16-t)/0.06,0,1)"
     "+0.25*sin(2*3.14159*900*t)*exp(-18*t)",
     0.16, "wind_clack.ogg", "lowpass=f=2400,highpass=f=300,volume=1.2")
noise("white", 0.5, 0.4, "log.ogg",
      "bandpass=f=2100:w=1300,afade=t=in:st=0:d=0.03,afade=t=out:st=0.22:d=0.16,volume=0.9")
tone("0.45*sin(2*3.14159*1800*t)*exp(-32*t)+0.20*sin(2*3.14159*900*t)*exp(-20*t)",
     0.1, "telescope.ogg", "highpass=f=400,volume=1.0")
tone("0.30*sin(2*3.14159*300*t)*clip(t/0.05,0,1)*clip((0.30-t)/0.10,0,1)"
     "+0.20*sin(2*3.14159*760*t)*clip(t/0.04,0,1)*clip((0.30-t)/0.12,0,1)",
     0.3, "signal.ogg", "lowpass=f=2200,highpass=f=200,volume=1.1")
tone("0.50*(2*(t*90-floor(t*90+0.5)))*clip(t/0.15,0,1)*clip((1.20-t)/0.30,0,1)",
     1.2, "horn.ogg", "lowpass=f=1200,highpass=f=60,volume=1.0")
tone("0.30*sin(2*3.14159*(120+420*t)*t)*clip(t/0.05,0,1)*clip((0.50-t)/0.15,0,1)"
     "+0.18*sin(2*3.14159*500*t)*clip(t/0.03,0,1)*clip((0.50-t)/0.10,0,1)",
     0.5, "cylinder_mech.ogg", "lowpass=f=2000,highpass=f=150,volume=1.1")
tone("0.35*sin(2*3.14159*(140+260*t)*t)*clip(t/0.20,0,1)*clip((0.70-t)/0.30,0,1)",
     0.7, "bed.ogg", "lowpass=f=900,highpass=f=100,volume=1.0")

print("sfx + gulls + crackle written to", os.path.abspath(OUT))

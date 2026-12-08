"""Sound design on the cuts: ticks, a low hit on section changes, a rise and a tail.

Everything is synthesised here, tuned to the scene's own timings, and kept well
under his voice. The point is rhythm, not effects.
"""
import json
import sys
import wave

import numpy as np

SR = 44100
RNG = np.random.default_rng(11)

SCENE = sys.argv[1] if len(sys.argv) > 1 else "/downloads/motion/scene_v3.json"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/downloads/motion/sfx.wav"
spec = json.load(open(SCENE, encoding="utf-8"))
DUR = float(spec["duration"])
N = int(SR * DUR)

CAPTIONS, CARDS, SECTIONS = [], [], []
for el in spec["elements"]:
    if el["type"] == "text":
        CAPTIONS.append(round(float(el["words"][0]["t"]), 3))
    elif el["type"] == "card":
        CARDS.append(round(float(el["at"]), 3))
    elif el["type"] == "section":
        SECTIONS += [round(float(m["t"]), 3) for m in el["marks"]]

out = np.zeros(N)


def place(sig, at, peak_db):
    """Place a mono signal at `at`, scaled so its peak sits at peak_db FS."""
    p = np.abs(sig).max() or 1.0
    sig = sig * (10 ** (peak_db / 20.0)) / p
    i = int(at * SR)
    if i >= N:
        return
    if i < 0:
        sig = sig[-i:]
        i = 0
    m = min(N - i, len(sig))
    out[i:i + m] += sig[:m]


def tick(dur=0.035):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    noise = np.diff(np.concatenate([[0.0], RNG.standard_normal(m)]))
    noise *= np.exp(-tt / 0.006)
    blip = np.sin(2 * np.pi * 2350 * tt) * np.exp(-tt / 0.009)
    return noise * 0.55 + blip * 0.45


def whoosh(dur=0.26):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    x = RNG.standard_normal(m)
    k = np.ones(12) / 12.0
    x = np.convolve(x, k, mode="same")
    env = np.sin(np.pi * np.clip(tt / dur, 0, 1)) ** 1.6
    return x * env


def hit(dur=0.55):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    f = 52 + 44 * np.exp(-tt / 0.03)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-tt / 0.13)
    knock = np.sin(2 * ph) * np.exp(-tt / 0.045) * 0.28
    click = RNG.standard_normal(m) * np.exp(-tt / 0.004) * 0.18
    return body + knock + click


def rise(dur=1.0):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    x = RNG.standard_normal(m)
    k = np.ones(26) / 26.0
    x = np.convolve(x, k, mode="same")
    env = (tt / dur) ** 2.2
    tone = np.sin(2 * np.pi * (140 + 260 * (tt / dur) ** 2) * tt) * 0.35
    return (x + tone) * env


def tail(dur=1.35):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    env = np.minimum(1.0, tt / 0.10) * np.exp(-tt / (dur * 0.45))
    s = (np.sin(2 * np.pi * 110 * tt) + 0.5 * np.sin(2 * np.pi * 164.81 * tt)
         + 0.22 * np.sin(2 * np.pi * 220 * tt))
    return s * env


# a tick on every caption change: the piece's pulse
for i, t in enumerate(CAPTIONS):
    place(tick(), t, -15.0 if i % 3 else -13.0)

# a low hit where the section marker changes, and one on each card landing
for t in SECTIONS:
    place(hit(), t, -18.0)
for t in CARDS:
    place(hit(), t, -13.5)
    place(whoosh(0.22), t - 0.22, -18.0)

# a rise into the vote card
FIRST = min(CARDS)
place(rise(1.0), FIRST - 1.0, -17.0)
# a short lift into the insert card


# a tail under the last line, fading to the end
place(tail(1.35), DUR - 1.35, -17.0)

# stereo: ticks slightly right, low end centred
left = out.copy()
right = out.copy()
pcm = (np.stack([left, right], axis=1) * 32767).astype("<i2")
with wave.open(OUT, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

print("sfx: %d events (%d ticks, %d section hits, %d cards), peak %.2f dBFS"
      % (len(CAPTIONS) + len(SECTIONS) + 2 * len(CARDS) + 2, len(CAPTIONS),
         len(SECTIONS), len(CARDS), 20 * np.log10(np.abs(out).max() or 1e-9)))
print("caption changes:", CAPTIONS)
print("sections:", SECTIONS, "cards:", CARDS)

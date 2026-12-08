"""A music bed at the measured tempo (94 BPM), generated in-house.

No third-party track, so no licence to check: it is synthesised here, tuned to the
beat's tempo, and mixed under his voice with ducking.
"""
import sys
import wave

import numpy as np

SR = 44100
DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 18.4
PAD_FROM = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
OUT = sys.argv[3] if len(sys.argv) > 3 else "bed.wav"
BPM = 94.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT
N = int(SR * DUR)
RNG = np.random.default_rng(7)

L = np.zeros(N)
R = np.zeros(N)


def add(sig, at, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i >= N or i < 0:
        return
    m = min(N - i, len(sig))
    gl = gain * (1.0 - 0.35 * pan)
    gr = gain * (1.0 + 0.35 * pan)
    L[i:i + m] += sig[:m] * gl
    R[i:i + m] += sig[:m] * gr


def kick(dur=0.34):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    f = 52 + 92 * np.exp(-tt / 0.022)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-tt / 0.058) * 0.95


def hat(dur=0.055):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    x = RNG.standard_normal(m)
    x = np.diff(np.concatenate([[0.0], x]))
    return x * np.exp(-tt / 0.011) * 0.20


def bass(f, dur):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    env = np.minimum(1.0, tt / 0.02) * np.exp(-tt / (dur * 0.7))
    return (np.sin(2 * np.pi * f * tt) + 0.28 * np.sin(4 * np.pi * f * tt)) * env * 0.34


def pad(freqs, dur):
    m = int(SR * dur)
    tt = np.arange(m) / SR
    env = np.minimum(1.0, tt / 0.3) * np.minimum(1.0, (dur - tt) / 0.4)
    s = np.zeros(m)
    for f in freqs:
        for d in (-0.14, 0.0, 0.14):
            s += np.sin(2 * np.pi * (f + d) * tt + RNG.uniform(0, 6))
    s /= (len(freqs) * 3.0)
    s = np.convolve(s, np.ones(11) / 11.0, mode="same")
    return s * env * 0.55


PROG = [[110.00, 164.81, 220.00],   # Am
        [87.31, 130.81, 174.61],    # F
        [130.81, 196.00, 261.63],   # C
        [98.00, 146.83, 196.00]]    # G

nbars = int(np.ceil(DUR / BAR)) + 1
for b in range(nbars):
    at = b * BAR
    ch = PROG[b % 4]
    if at + BAR > PAD_FROM:
        add(pad(ch, BAR * 0.98), at, 0.85)
        add(bass(ch[0] / 2.0, BAR * 0.92), at, 0.75)
    for k in range(4):
        bt = at + k * BEAT
        if k in (0, 2):
            add(kick(), bt, 1.0)
        elif k == 3 and b % 2 == 1:
            add(kick(), bt, 0.45)
    for k in range(8):
        add(hat(), at + k * BEAT / 2.0, 0.55 if k % 2 else 0.30,
            0.35 if k % 2 else -0.35)

# trim, normalise, fade
L = L[:N]
R = R[:N]
peak = max(np.abs(L).max(), np.abs(R).max()) or 1.0
L *= 0.34 / peak
R *= 0.34 / peak
fade_in = int(0.06 * SR)
fade_out = int(0.8 * SR)
env = np.ones(N)
env[:fade_in] = np.linspace(0, 1, fade_in)
env[-fade_out:] = np.linspace(1, 0, fade_out)
L *= env
R *= env

data = np.stack([L, R], axis=1)
pcm = (np.clip(data, -1, 1) * 32767).astype("<i2")
with wave.open(OUT, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print("wrote %s %.2fs %d BPM peak %.2f" % (OUT, DUR, BPM, float(np.abs(data).max())))

"""Own music bed and sound effects (no third-party rights). Writes public/bed*.wav."""
import wave
from pathlib import Path
import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "public"
BPM = 112
BEAT = 60 / BPM
rng = np.random.default_rng(7)


def add(sig, at, gain=1.0):
    N = len(mix)
    i = int(at * SR)
    if i >= N:
        return
    n = min(len(sig), N - i)
    mix[i : i + n] += sig[:n] * gain


def t(d):
    return np.arange(int(d * SR)) / SR


def note(m):
    return 440 * 2 ** ((m - 69) / 12)


def pad(midis, d):
    x = t(d)
    s = sum(
        np.sin(2 * np.pi * note(m) * x) + 0.5 * np.sin(2 * np.pi * note(m) * 1.004 * x)
        for m in midis
    )
    env = np.minimum(1, x / 0.35) * np.minimum(1, (d - x) / 0.5)
    return s * env / len(midis)


def pluck(m, d=0.35):
    x = t(d)
    f = note(m)
    return (np.sin(2 * np.pi * f * x) + 0.3 * np.sin(4 * np.pi * f * x)) * np.exp(-x * 11)


def kick():
    x = t(0.28)
    f = 48 + 90 * np.exp(-x * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x * 13)


def hat():
    x = t(0.06)
    n = rng.standard_normal(len(x))
    return np.diff(n, prepend=0) * np.exp(-x * 80)


def whoosh(d=0.55):
    x = t(d)
    n = rng.standard_normal(len(x))
    out = np.zeros_like(n)
    y = 0.0
    for i, v in enumerate(n):
        a = 0.01 + 0.25 * (i / len(n)) ** 2
        y += a * (v - y)
        out[i] = y
    return out * np.sin(np.pi * x / d) ** 2


def pop(f=620):
    x = t(0.12)
    sweep = f * (1 + 0.8 * np.exp(-x * 60))
    return np.sin(2 * np.pi * np.cumsum(sweep) / SR) * np.exp(-x * 35)


def tick():
    x = t(0.03)
    return np.sin(2 * np.pi * 2400 * x) * np.exp(-x * 220)


def impact():
    x = t(1.1)
    f = 40 + 60 * np.exp(-x * 9)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x * 3.5)


def chime(midis):
    x = t(1.6)
    return sum(np.sin(2 * np.pi * note(m) * x) * np.exp(-x * (2.5 + i)) for i, m in enumerate(midis)) / 2


def effects_aviso():
    # Effects, at the same seconds as the picture (Ad.tsx).
    add(impact(), 0.0, 0.5)
    add(pop(260), 0.84, 0.3)
    for cut in (2.15, 6.1, 9.0, 12.0, 14.95):
        add(whoosh(), cut, 0.55)
    add(pop(520), 3.15, 0.35)  # tap on +
    for at in (4.0, 4.18, 4.36, 4.54):  # typing
        add(tick(), at, 0.25)
    add(pop(700), 5.15, 0.3)  # category
    add(chime([79, 84, 88]), 5.65, 0.22)  # saved
    for n in range(5):
        add(pop(480 + 70 * n), 6.9 + 0.22 * n, 0.2)
    for n in range(10):
        add(tick(), 9.8 + 0.11 * n, 0.16)
    add(impact(), 10.95, 0.45)
    add(pop(300), 11.5, 0.35)
    for n in range(4):
        add(pop(500 + 90 * n), 12.45 + 0.36 * n, 0.26)
    add(impact(), 15.15, 0.6)
    add(chime([72, 79, 84, 88]), 15.2, 0.3)
    add(pop(660), 17.95, 0.3)


def effects_presupuestos():
    # Effects, at the same seconds as the picture (Presupuestos.tsx).
    add(impact(), 0.0, 0.5)
    for n in range(18):
        add(tick(), 0.15 + n * 0.085, 0.12)
    add(impact(), 1.7, 0.35)
    for cut in (2.05, 5.25, 7.9, 10.95, 14.45, 17.05):
        add(whoosh(), cut, 0.55)
    add(pop(520), 3.05, 0.35)
    add(pop(700), 4.25, 0.3)
    for at in (4.8, 5.0, 5.15):
        add(tick(), at, 0.25)
    for n in range(3):
        add(pop(480 + 80 * n), 5.9 + 0.55 * n, 0.3)
    for n in range(8):
        add(tick(), 8.4 + 0.13 * n, 0.16)
    add(chime([84, 79]), 9.55, 0.3)
    add(impact(), 12.8, 0.45)
    add(pop(300), 12.9, 0.35)
    for n in range(4):
        add(pop(560 + 60 * n), 13.5 + 0.2 * n, 0.2)
    add(pop(620), 15.2, 0.3)
    add(impact(), 17.28, 0.6)
    add(chime([72, 79, 84, 88]), 17.33, 0.3)
    add(pop(660), 20.18, 0.3)


for name, DUR, effects in (("bed.wav", 23.2, effects_aviso), ("bed-presupuestos.wav", 24.2, effects_presupuestos)):
    N = int(SR * DUR)
    mix = np.zeros(N)
    rng = np.random.default_rng(7)
    # Harmony: minor (the problem) for the hook, then a warm progression.
    add(pad([45, 52, 57, 60], 2.5), 0, 0.22)
    chords = [[48, 55, 60, 64], [43, 55, 59, 62], [45, 52, 60, 64], [41, 53, 57, 60]]
    start = 2.3
    bar = BEAT * 4
    i = 0
    while start + i * bar < DUR:
        c = chords[i % 4]
        add(pad(c, min(bar + 0.4, DUR - start - i * bar + 0.01)), start + i * bar, 0.2)
        for k in range(8):
            add(pluck(c[[1, 2, 3, 2, 1, 3, 2, 3][k]] + 12), start + i * bar + k * BEAT / 2, 0.09)
        i += 1
    beat = start
    k = 0
    while beat < DUR - 1.8:
        add(kick(), beat, 0.42)
        add(hat(), beat + BEAT / 2, 0.05)
        if k % 2:
            add(hat(), beat + BEAT * 0.75, 0.03)
        beat += BEAT
        k += 1
    effects()
    fade = np.minimum(1, (DUR - np.arange(N) / SR) / 1.2)
    mix *= fade
    mix = np.tanh(mix * 1.1)
    mix *= 0.8 / np.max(np.abs(mix))
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype(np.int16).tobytes())
    print(name, "ok")

"""Own music bed (no third-party rights): soft plucked chords. Writes public/bed.wav."""
import json, wave
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SR = 44100
t_total = json.loads((ROOT / "src/timeline.json").read_text())
DUR = t_total["frames"] / t_total["fps"]
N = int(SR * DUR)
mix = np.zeros(N)
rng = np.random.default_rng(3)
BEAT = 60 / 96

def add(sig, at, gain):
    i = int(at * SR)
    n = min(len(sig), N - i)
    if n > 0:
        mix[i : i + n] += sig[:n] * gain

def note(m):
    return 440 * 2 ** ((m - 69) / 12)

def string(m, d=1.4):
    """Karplus-Strong: sounds close to a nylon string."""
    period = int(SR / note(m))
    buf = rng.uniform(-1, 1, period)
    buf = (buf + np.roll(buf, 1)) / 2
    out = np.zeros(int(SR * d))
    for i in range(len(out)):
        j = i % period
        out[i] = buf[j]
        buf[j] = 0.497 * (buf[j] + buf[(j + 1) % period])
    return out * np.minimum(1, (d - np.arange(len(out)) / SR) / 0.2)

def pad(midis, d):
    x = np.arange(int(d * SR)) / SR
    s = sum(np.sin(2 * np.pi * note(m) * x) for m in midis) / len(midis)
    return s * np.minimum(1, x / 0.6) * np.minimum(1, (d - x) / 0.6)

def shaker():
    x = np.arange(int(0.09 * SR)) / SR
    return np.diff(rng.standard_normal(len(x)), prepend=0) * np.sin(np.pi * x / 0.09) ** 2

chords = [[48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [41, 53, 57, 60]]
bar, k = BEAT * 4, 0
while k * bar < DUR:
    c = chords[k % 4]
    add(pad(c[:3], bar + 0.5), k * bar, 0.12)
    for n, idx in enumerate([0, 2, 1, 3, 2, 1, 3, 2]):
        add(string(c[idx] + (12 if idx else 0)), k * bar + n * BEAT / 2, 0.22 if n % 2 == 0 else 0.15)
    for n in range(8):
        if k > 0:
            add(shaker(), k * bar + n * BEAT / 2, 0.012 if n % 2 == 0 else 0.022)
    k += 1

x = np.arange(N) / SR
mix *= np.minimum(1, x / 0.4) * np.minimum(1, (DUR - x) / 1.5)
mix *= 0.8 / np.max(np.abs(mix))
with wave.open(str(ROOT / "public/bed.wav"), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes())
print("bed.wav", round(DUR, 2))

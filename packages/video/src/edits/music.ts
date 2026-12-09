import { EDIT_MAX_SECONDS } from "@radev/core";

// La música propia de una edición sin música subida (ADR 0037): acordes de cuerdas pulsadas, un
// colchón suave y un shaker, a 96 BPM. Es la de la prueba de la casa (`spikes/video-edit`,
// `music.py`), hecha por código: sin derechos de terceros y sin servicios pagos. Siempre sale igual
// (semilla fija), y dura lo máximo que puede durar un video: la composición la corta y le hace el
// fundido del final.

export const MUSIC_BED_RATE = 44_100;

/** Números al azar con semilla (mulberry32): la misma música en cada máquina. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHORDS = [
  [48, 55, 60, 64],
  [43, 55, 59, 62],
  [45, 57, 60, 64],
  [41, 53, 57, 60],
] as const;
const ARPEGGIO = [0, 2, 1, 3, 2, 1, 3, 2] as const;
const BEAT = 60 / 96;

/** La música, mono 16 bits a `rate`. */
export function musicBed(seconds: number = EDIT_MAX_SECONDS, rate = MUSIC_BED_RATE): Int16Array {
  const n = Math.round(seconds * rate);
  const mix = new Float64Array(n);
  const random = seeded(3);
  const uniform = () => random() * 2 - 1;
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

  const add = (signal: Float64Array, at: number, gain: number) => {
    const start = Math.floor(at * rate);
    const count = Math.min(signal.length, n - start);
    for (let k = 0; k < count; k++)
      mix[start + k] = (mix[start + k] ?? 0) + (signal[k] ?? 0) * gain;
  };

  /** Karplus-Strong: suena parecido a una cuerda de nylon. */
  const string = (midi: number, duration = 1.4) => {
    const period = Math.floor(rate / freq(midi));
    const noise = Float64Array.from({ length: period }, uniform);
    const buffer = noise.map((v, j) => (v + (noise[(j - 1 + period) % period] ?? 0)) / 2);
    const out = new Float64Array(Math.floor(rate * duration));
    for (let i = 0; i < out.length; i++) {
      const j = i % period;
      out[i] = buffer[j] ?? 0;
      buffer[j] = 0.497 * ((buffer[j] ?? 0) + (buffer[(j + 1) % period] ?? 0));
      out[i] = (out[i] ?? 0) * Math.min(1, (duration - i / rate) / 0.2);
    }
    return out;
  };

  const pad = (midis: readonly number[], duration: number) => {
    const out = new Float64Array(Math.floor(duration * rate));
    for (let i = 0; i < out.length; i++) {
      const x = i / rate;
      let sum = 0;
      for (const midi of midis) sum += Math.sin(2 * Math.PI * freq(midi) * x);
      out[i] = (sum / midis.length) * Math.min(1, x / 0.6) * Math.min(1, (duration - x) / 0.6);
    }
    return out;
  };

  const shaker = () => {
    const length = Math.floor(0.09 * rate);
    const out = new Float64Array(length);
    let previous = 0;
    for (let i = 0; i < length; i++) {
      const noise = normal();
      out[i] = (noise - previous) * Math.sin((Math.PI * (i / rate)) / 0.09) ** 2;
      previous = noise;
    }
    return out;
  };

  const bar = BEAT * 4;
  for (let k = 0; k * bar < seconds; k++) {
    const chord = CHORDS[k % CHORDS.length] ?? CHORDS[0];
    add(pad(chord.slice(0, 3), bar + 0.5), k * bar, 0.12);
    ARPEGGIO.forEach((note, i) => {
      const midi = chord[note] + (note ? 12 : 0);
      add(string(midi), k * bar + (i * BEAT) / 2, i % 2 === 0 ? 0.22 : 0.15);
    });
    if (k > 0) {
      for (let i = 0; i < 8; i++)
        add(shaker(), k * bar + (i * BEAT) / 2, i % 2 === 0 ? 0.012 : 0.022);
    }
  }

  let peak = 0;
  for (let i = 0; i < n; i++) {
    mix[i] = (mix[i] ?? 0) * Math.min(1, i / rate / 0.4);
    peak = Math.max(peak, Math.abs(mix[i] ?? 0));
  }
  const gain = peak > 0 ? (0.8 * 32767) / peak : 0;
  return Int16Array.from(mix, (v) => Math.round(v * gain));
}

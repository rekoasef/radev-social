import { writeFileSync } from "node:fs";

// The music and the effects, made by code: nobody's rights, no paid services. A slow hip hop
// (88 BPM, A minor): electric piano, bass, kick, snare and hats with swing.

export const RATE = 48_000;
export const BEAT = 60 / 88;
export const BAR = BEAT * 4;

/** Random numbers with a seed: the same sound on every machine. */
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

type Sound = { left: Float64Array; right: Float64Array };
export const blank = (seconds: number): Sound => ({
  left: new Float64Array(Math.ceil(seconds * RATE)),
  right: new Float64Array(Math.ceil(seconds * RATE)),
});

/** Adds a mono sound at a second, with its gain and its side (−1 left, 1 right). */
export function add(to: Sound, sound: Float64Array, at: number, gain = 1, pan = 0) {
  const start = Math.round(at * RATE);
  const l = gain * Math.min(1, 1 - pan);
  const r = gain * Math.min(1, 1 + pan);
  for (let i = 0; i < sound.length; i++) {
    const k = start + i;
    if (k < 0 || k >= to.left.length) continue;
    const v = sound[i] ?? 0;
    to.left[k] = (to.left[k] ?? 0) + v * l;
    to.right[k] = (to.right[k] ?? 0) + v * r;
  }
}

const make = (seconds: number, f: (t: number, i: number) => number) =>
  Float64Array.from({ length: Math.round(seconds * RATE) }, (_, i) => f(i / RATE, i));
const TAU = Math.PI * 2;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Noise through a band filter whose centre moves (state variable filter). */
function sweep(
  seconds: number,
  centre: (p: number) => number,
  loud: (p: number) => number,
  seed: number,
  q = 0.6,
): Float64Array {
  const random = seeded(seed);
  let low = 0;
  let band = 0;
  return make(seconds, (t) => {
    const p = t / seconds;
    const f = 2 * Math.sin((Math.PI * Math.min(9000, centre(p))) / RATE);
    const high = random() * 2 - 1 - low - q * band;
    band += f * high;
    low += f * band;
    return band * loud(p);
  });
}

// --- Instruments
const kick = make(0.32, (t) => {
  const phase = TAU * (46 * t + (110 / 28) * (1 - Math.exp(-28 * t)));
  return Math.tanh(1.7 * Math.sin(phase)) * Math.exp(-9 * t) * Math.min(1, t / 0.001);
});
const snare = (() => {
  const body = sweep(
    0.24,
    () => 2100,
    (p) => Math.exp(-6.5 * p),
    11,
    1.1,
  );
  return body.map((v, i) => {
    const t = i / RATE;
    return 0.75 * v + 0.45 * Math.sin(TAU * 188 * t) * Math.exp(-26 * t);
  });
})();
const hat = (open: boolean) =>
  sweep(
    open ? 0.2 : 0.055,
    () => 8800,
    (p) => Math.exp(-(open ? 4 : 5) * p),
    open ? 23 : 22,
    0.9,
  );
const closed = hat(false);
const opened = hat(true);

const piano = (midi: number, seconds: number) =>
  make(seconds, (t) => {
    const f = hz(midi);
    const bell = Math.sin(TAU * f * 2 * t) * 1.1 * Math.exp(-5 * t);
    const tremolo = 1 + 0.12 * Math.sin(TAU * 4.6 * t);
    const tail = Math.min(1, (seconds - t) / 0.12) * Math.min(1, t / 0.006);
    return Math.sin(TAU * f * t + bell) * Math.exp(-1.15 * t) * tremolo * tail;
  });
const bass = (midi: number, seconds: number) =>
  make(seconds, (t) => {
    const f = hz(midi);
    const tone = Math.sin(TAU * f * t) + 0.28 * Math.sin(TAU * 2 * f * t);
    return (
      Math.tanh(1.3 * tone) *
      Math.exp(-1.6 * t) *
      Math.min(1, t / 0.008, Math.max(0, seconds - t) / 0.04)
    );
  });

/** Am9 · Fmaj7 · Dm9 · E7: the piano's notes and the bass's. */
const CHORDS = [
  { notes: [57, 60, 64, 67, 71], root: 33 },
  { notes: [53, 57, 60, 64], root: 29 },
  { notes: [50, 57, 60, 64, 65], root: 38 },
  { notes: [52, 56, 62, 64], root: 28 },
] as const;

/** One bar. `drums` off: only the chords (the beginning, and before the rhythm comes in). */
function bar(to: Sound, at: number, n: number, drums: boolean, random: () => number) {
  const chord = CHORDS[n % CHORDS.length] ?? CHORDS[0];
  const human = () => (random() - 0.5) * 0.012;
  const strum = (when: number, gain: number, seconds: number) => {
    chord.notes.forEach((note, k) => {
      add(to, piano(note, seconds), when + k * 0.011 + human(), gain, (k - 2) * 0.16);
    });
  };
  strum(at, 0.105, BEAT * 2.4);
  strum(at + BEAT * 2.5, 0.065, BEAT * 1.3);
  if (!drums) return;
  const eighth = BEAT / 2;
  const swing = eighth * 0.16;
  for (const [beat, gain] of [
    [0, 1],
    [1.75, 0.55],
    [2.5, 0.85],
  ] as const) {
    add(to, kick, at + beat * BEAT + human(), gain * 0.62);
  }
  for (const beat of [1, 3]) add(to, snare, at + beat * BEAT + human(), 0.5);
  for (let k = 0; k < 8; k++) {
    const late = k % 2 ? swing : 0;
    const last = k === 7 && n % 2 === 1;
    const gain = (k % 2 ? 0.1 : 0.16) * (0.85 + 0.3 * random());
    add(to, last ? opened : closed, at + k * eighth + late + human(), gain, 0.25);
  }
  for (const [beat, length, step] of [
    [0, 1.5, 0],
    [1.75, 0.6, 0],
    [2.5, 1.2, n % 2 ? 7 : 0],
  ] as const) {
    add(to, bass(chord.root + step, length * BEAT), at + beat * BEAT, 0.34);
  }
}

export type MusicPlan = {
  seconds: number;
  /** Second where the rhythm comes in. */
  beatAt: number;
  /** Seconds without music, or null; the rhythm comes back right at its end. */
  silence: { from: number; to: number } | null;
  /** Where the rhythm stops and one last chord stays; null: it goes on to the end. */
  stopAt: number | null;
};

/** The music of a video: every entrance falls exactly on the first beat of a bar. */
export function music({ seconds, beatAt, silence, stopAt }: MusicPlan): Sound {
  const out = blank(seconds + 2);
  const random = seeded(7);
  const section = (from: number, to: number, start: number, drums: boolean, first: number) => {
    const layer = blank(seconds + 2);
    for (let n = 0, at = start; at < to; n++, at += BAR) bar(layer, at, first + n, drums, random);
    const a = Math.round(from * RATE);
    const b = Math.round(to * RATE);
    for (let i = Math.max(0, a); i < Math.min(b, out.left.length); i++) {
      // Enters on its beat and leaves in 30 ms.
      const edge = Math.min(1, (b - i) / (0.03 * RATE), (i - a + 1) / (0.002 * RATE));
      out.left[i] = (out.left[i] ?? 0) + (layer.left[i] ?? 0) * edge;
      out.right[i] = (out.right[i] ?? 0) + (layer.right[i] ?? 0) * edge;
    }
  };
  const intro = Math.ceil(beatAt / BAR);
  section(0, beatAt, beatAt - intro * BAR, false, CHORDS.length * 4 - intro);
  const end = stopAt ?? seconds;
  section(beatAt, silence?.from ?? end, beatAt, true, 0);
  if (silence) section(silence.to, end, silence.to, true, 0);
  if (stopAt !== null) {
    CHORDS[0].notes.forEach((note, k) => {
      add(out, piano(note, 3), stopAt + k * 0.018, 0.15, (k - 2) * 0.2);
    });
    add(out, bass(CHORDS[0].root, 2.2), stopAt, 0.4);
  }
  return out;
}

// --- Effects
export const whoosh = (seconds = 0.42) =>
  sweep(
    seconds,
    (p) => 500 + 4200 * Math.sin(Math.PI * Math.min(1, p * 1.15)) ** 2,
    (p) => Math.sin(Math.PI * p) ** 2,
    41,
    0.7,
  );
export const pop = make(
  0.09,
  (t) => Math.sin(TAU * (420 * t + 2600 * t * t)) * Math.exp(-42 * t) * Math.min(1, t / 0.002),
);
export const hit = make(0.7, (t) => {
  const phase = TAU * (38 * t + (95 / 14) * (1 - Math.exp(-14 * t)));
  return Math.tanh(1.5 * Math.sin(phase)) * Math.exp(-5.5 * t) * Math.min(1, t / 0.002);
});
/** The chord that stays under the brand's closing. Apart from the music, whose level follows its peak. */
export const ending = (seconds: number) =>
  make(
    seconds,
    (t) =>
      [45, 57, 60, 64, 71].reduce(
        (sum, note) => sum + Math.sin(TAU * hz(note) * t) * (1 + 0.1 * Math.sin(TAU * 4.6 * t)),
        0,
      ) *
      0.2 *
      Math.exp(-0.55 * t) *
      Math.min(1, t / 0.01, (seconds - t) / 0.4),
  );
/** A marker on paper: short strokes of noise. */
export const scratch = (seconds: number) =>
  sweep(
    seconds,
    (p) => 2600 + 1500 * Math.sin(p * 19),
    (p) => Math.sin(Math.PI * p) * (0.55 + 0.45 * Math.sin(p * 31)),
    61,
    0.8,
  );
/** The tick of a step: two short wood-like knocks. */
export const tick = make(0.12, (t) => {
  const knock = (at: number, f: number) =>
    t < at ? 0 : Math.sin(TAU * f * (t - at)) * Math.exp(-70 * (t - at));
  return knock(0, 980) * 0.7 + knock(0.05, 1470);
});
/** A noise that grows until the beat comes back. */
export const riser = (seconds: number) =>
  sweep(
    seconds,
    (p) => 400 + 5200 * p * p,
    (p) => p ** 2.4 * Math.min(1, (1 - p) / 0.02),
    53,
    0.5,
  );

/** Stereo 16 bits, with its loudest point at `peak`. */
export function writeWav(path: string, sound: Sound, peak: number | null = null) {
  const n = sound.left.length;
  let top = 0;
  for (let i = 0; i < n; i++) {
    top = Math.max(top, Math.abs(sound.left[i] ?? 0), Math.abs(sound.right[i] ?? 0));
  }
  const gain = peak === null ? 1 : peak / (top || 1);
  const bytes = Buffer.alloc(44 + n * 4);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(36 + n * 4, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(2, 22);
  bytes.writeUInt32LE(RATE, 24);
  bytes.writeUInt32LE(RATE * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(n * 4, 40);
  const sample = (v: number) => Math.round(Math.max(-1, Math.min(1, v * gain)) * 32767);
  for (let i = 0; i < n; i++) {
    bytes.writeInt16LE(sample(sound.left[i] ?? 0), 44 + i * 4);
    bytes.writeInt16LE(sample(sound.right[i] ?? 0), 46 + i * 4);
  }
  writeFileSync(path, bytes);
}

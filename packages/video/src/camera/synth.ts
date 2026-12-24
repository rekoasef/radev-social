// What the sounds made by code are built with (ADR 0037, C4c): notes, noise and a stereo track to put
// them on. No I/O: the same numbers in the panel and in the worker.
export const SOUND_RATE = 48_000;
export const TAU = Math.PI * 2;
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Random numbers with a seed: the same sound on every machine. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stereo, at `SOUND_RATE`. */
export type Sound = { left: Float32Array; right: Float32Array };

export const blank = (seconds: number): Sound => ({
  left: new Float32Array(Math.max(1, Math.ceil(seconds * SOUND_RATE))),
  right: new Float32Array(Math.max(1, Math.ceil(seconds * SOUND_RATE))),
});

/** Adds a mono sound at a second, with its gain and its side (−1 left, 1 right). */
export function add(to: Sound, sound: Float32Array, at: number, gain = 1, pan = 0) {
  const start = Math.round(at * SOUND_RATE);
  const l = gain * Math.min(1, 1 - pan);
  const r = gain * Math.min(1, 1 + pan);
  const from = Math.max(0, -start);
  const to_ = Math.min(sound.length, to.left.length - start);
  for (let i = from; i < to_; i++) {
    const v = sound[i] as number;
    to.left[start + i] = (to.left[start + i] as number) + v * l;
    to.right[start + i] = (to.right[start + i] as number) + v * r;
  }
}

export const make = (seconds: number, f: (t: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * SOUND_RATE) }, (_, i) => f(i / SOUND_RATE));

/** Noise through a band filter whose centre moves (state variable filter). */
export function sweep(
  seconds: number,
  centre: (p: number) => number,
  loud: (p: number) => number,
  seed: number,
  q = 0.6,
): Float32Array {
  const random = seeded(seed);
  let low = 0;
  let band = 0;
  return make(seconds, (t) => {
    const p = t / seconds;
    const f = 2 * Math.sin((Math.PI * Math.min(9000, centre(p))) / SOUND_RATE);
    const high = random() * 2 - 1 - low - q * band;
    band += f * high;
    low += f * band;
    return band * loud(p);
  });
}

/** The same note is made once: a video repeats the same few dozen many times. */
export function memo<A extends unknown[]>(build: (...args: A) => Float32Array) {
  const made = new Map<string, Float32Array>();
  return (...args: A) => {
    const key = args.join(",");
    let sound = made.get(key);
    if (!sound) {
      sound = build(...args);
      made.set(key, sound);
    }
    return sound;
  };
}

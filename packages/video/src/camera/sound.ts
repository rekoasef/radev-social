// The music and the effects of an on-camera video (ADR 0037, C4c), made by code as in the real test
// (spikes/video-camera, `sound.ts`): nobody's rights, no paid services. A slow hip hop (88 BPM,
// A minor): electric piano, bass, kick, snare and hats with swing. No I/O: the panel turns it into
// a file in the browser and the worker writes it before the render, from the same numbers.
import { z } from "zod";

export const SOUND_RATE = 48_000;
const BEAT = 60 / 88;
const BAR = BEAT * 4;
const TAU = Math.PI * 2;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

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

/** Stereo, at `SOUND_RATE`. */
export type Sound = { left: Float32Array; right: Float32Array };

const blank = (seconds: number): Sound => ({
  left: new Float32Array(Math.max(1, Math.ceil(seconds * SOUND_RATE))),
  right: new Float32Array(Math.max(1, Math.ceil(seconds * SOUND_RATE))),
});

/** Adds a mono sound at a second, with its gain and its side (−1 left, 1 right). */
function add(to: Sound, sound: Float32Array, at: number, gain = 1, pan = 0) {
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

const make = (seconds: number, f: (t: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * SOUND_RATE) }, (_, i) => f(i / SOUND_RATE));

/** Noise through a band filter whose centre moves (state variable filter). */
function sweep(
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
function memo<A extends unknown[]>(build: (...args: A) => Float32Array) {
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

// --- Instruments (made the first time they are needed).
const kick = memo(() =>
  make(0.32, (t) => {
    const phase = TAU * (46 * t + (110 / 28) * (1 - Math.exp(-28 * t)));
    return Math.tanh(1.7 * Math.sin(phase)) * Math.exp(-9 * t) * Math.min(1, t / 0.001);
  }),
);
const snare = memo(() => {
  const body = sweep(
    0.24,
    () => 2100,
    (p) => Math.exp(-6.5 * p),
    11,
    1.1,
  );
  return body.map((v, i) => {
    const t = i / SOUND_RATE;
    return 0.75 * v + 0.45 * Math.sin(TAU * 188 * t) * Math.exp(-26 * t);
  });
});
const hat = memo((open: boolean) =>
  sweep(
    open ? 0.2 : 0.055,
    () => 8800,
    (p) => Math.exp(-(open ? 4 : 5) * p),
    open ? 23 : 22,
    0.9,
  ),
);
const piano = memo((midi: number, seconds: number) =>
  make(seconds, (t) => {
    const f = hz(midi);
    const bell = Math.sin(TAU * f * 2 * t) * 1.1 * Math.exp(-5 * t);
    const tremolo = 1 + 0.12 * Math.sin(TAU * 4.6 * t);
    const tail = Math.min(1, (seconds - t) / 0.12) * Math.min(1, t / 0.006);
    return Math.sin(TAU * f * t + bell) * Math.exp(-1.15 * t) * tremolo * tail;
  }),
);
const bass = memo((midi: number, seconds: number) =>
  make(seconds, (t) => {
    const f = hz(midi);
    const tone = Math.sin(TAU * f * t) + 0.28 * Math.sin(TAU * 2 * f * t);
    return (
      Math.tanh(1.3 * tone) *
      Math.exp(-1.6 * t) *
      Math.min(1, t / 0.008, Math.max(0, seconds - t) / 0.04)
    );
  }),
);

/** Am9 · Fmaj7 · Dm9 · E7: the piano's notes and the bass's. */
const CHORDS = [
  { notes: [57, 60, 64, 67, 71], root: 33 },
  { notes: [53, 57, 60, 64], root: 29 },
  { notes: [50, 57, 60, 64, 65], root: 38 },
  { notes: [52, 56, 62, 64], root: 28 },
] as const;

/** One bar. `drums` off: only the chords (the beginning, before the rhythm comes in). */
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
    add(to, kick(), at + beat * BEAT + human(), gain * 0.62);
  }
  for (const beat of [1, 3]) add(to, snare(), at + beat * BEAT + human(), 0.5);
  for (let k = 0; k < 8; k++) {
    const late = k % 2 ? swing : 0;
    const last = k === 7 && n % 2 === 1;
    const gain = (k % 2 ? 0.1 : 0.16) * (0.85 + 0.3 * random());
    add(to, hat(last), at + k * eighth + late + human(), gain, 0.25);
  }
  for (const [beat, length, step] of [
    [0, 1.5, 0],
    [1.75, 0.6, 0],
    [2.5, 1.2, n % 2 ? 7 : 0],
  ] as const) {
    add(to, bass(chord.root + step, length * BEAT), at + beat * BEAT, 0.34);
  }
}

/** Where the music changes, in seconds of the video. */
export type MusicPlan = {
  seconds: number;
  /** Where the rhythm comes in (before it, only the chords). */
  beatAt: number;
  /** Seconds without music, or null; the rhythm comes back right at its end. */
  silence: { from: number; to: number } | null;
  /** Where the rhythm stops and one last chord stays (the end card); null: it goes on. */
  stopAt: number | null;
};

/** The music of a video: every entrance falls exactly on the first beat of a bar. */
export function makeMusic({ seconds, beatAt, silence, stopAt }: MusicPlan): Sound {
  const out = blank(seconds);
  const random = seeded(7);
  const section = (from: number, to: number, start: number, drums: boolean, first: number) => {
    if (to <= from) return;
    const layer = blank(seconds);
    for (let n = 0, at = start; at < to; n++, at += BAR) bar(layer, at, first + n, drums, random);
    const a = Math.round(from * SOUND_RATE);
    const b = Math.round(to * SOUND_RATE);
    for (let i = Math.max(0, a); i < Math.min(b, out.left.length); i++) {
      // Enters on its beat and leaves in 30 ms.
      const edge = Math.min(1, (b - i) / (0.03 * SOUND_RATE), (i - a + 1) / (0.002 * SOUND_RATE));
      out.left[i] = (out.left[i] as number) + (layer.left[i] as number) * edge;
      out.right[i] = (out.right[i] as number) + (layer.right[i] as number) * edge;
    }
  };
  const intro = Math.ceil(beatAt / BAR);
  section(0, beatAt, beatAt - intro * BAR, false, CHORDS.length * 4 - intro);
  const end = stopAt ?? seconds;
  section(beatAt, Math.min(silence?.from ?? end, end), beatAt, true, 0);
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
const whoosh = memo((seconds: number) =>
  sweep(
    seconds,
    (p) => 500 + 4200 * Math.sin(Math.PI * Math.min(1, p * 1.15)) ** 2,
    (p) => Math.sin(Math.PI * p) ** 2,
    41,
    0.7,
  ),
);
const pop = memo(() =>
  make(
    0.09,
    (t) => Math.sin(TAU * (420 * t + 2600 * t * t)) * Math.exp(-42 * t) * Math.min(1, t / 0.002),
  ),
);
const hit = memo(() =>
  make(0.7, (t) => {
    const phase = TAU * (38 * t + (95 / 14) * (1 - Math.exp(-14 * t)));
    return Math.tanh(1.5 * Math.sin(phase)) * Math.exp(-5.5 * t) * Math.min(1, t / 0.002);
  }),
);
/** A marker on paper (C6c): the circle being drawn. */
const scratch = memo((seconds: number) =>
  sweep(
    seconds,
    (p) => 2600 + 1500 * Math.sin(p * 19),
    (p) => Math.sin(Math.PI * p) * (0.55 + 0.45 * Math.sin(p * 31)),
    61,
    0.8,
  ),
);
/** The tick of a step (C6a): two short wood-like knocks. */
const tick = memo(() =>
  make(0.12, (t) => {
    const knock = (at: number, f: number) =>
      t < at ? 0 : Math.sin(TAU * f * (t - at)) * Math.exp(-70 * (t - at));
    return knock(0, 980) * 0.7 + knock(0.05, 1470);
  }),
);
/** The chord that stays under the end card. */
const ending = memo((seconds: number) =>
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
  ),
);
/** A noise that grows until the beat comes back. */
const riser = memo((seconds: number) =>
  sweep(
    seconds,
    (p) => 400 + 5200 * p * p,
    (p) => p ** 2.4 * Math.min(1, (1 - p) / 0.02),
    53,
    0.5,
  ),
);

/** A key of a typewriter (ADR 0050); four of them, so that a phrase does not sound like a drill. */
const key = memo((which: number) => {
  const random = seeded(71 + which);
  const f = 1500 + 170 * which;
  return make(0.06, (t) => {
    const click = (random() * 2 - 1) * Math.exp(-420 * t);
    const body = Math.sin(TAU * f * t) * Math.exp(-150 * t);
    const thock = Math.sin(TAU * (210 + 12 * which) * t) * Math.exp(-75 * t);
    return (0.55 * click + 0.3 * body + 0.6 * thock) * Math.min(1, t / 0.0006);
  });
});
/** A stroke of a brush or a marker, in one go. */
const stroke = memo((seconds: number) =>
  sweep(
    seconds,
    (p) => 1500 + 2900 * p,
    (p) => Math.min(1, p / 0.12) * (1 - p) ** 0.7 * (0.8 + 0.2 * Math.sin(p * 47)),
    67,
    0.9,
  ),
);
/** Something heavy landing: lower and longer than a hit. */
const boom = memo(() =>
  make(1.1, (t) => {
    const phase = TAU * (33 * t + (90 / 11) * (1 - Math.exp(-11 * t)));
    return Math.tanh(2 * Math.sin(phase)) * Math.exp(-3.8 * t) * Math.min(1, t / 0.002);
  }),
);
/** The camera closing in at once: a dry knock with some air. */
const punch = memo(() => {
  const air = sweep(
    0.2,
    (p) => 1800 - 1200 * p,
    (p) => Math.exp(-7 * p),
    73,
    0.8,
  );
  return air.map((v, i) => {
    const t = i / SOUND_RATE;
    const phase = TAU * (70 * t + (120 / 40) * (1 - Math.exp(-40 * t)));
    return 0.35 * v + Math.sin(phase) * Math.exp(-20 * t) * Math.min(1, t / 0.001);
  });
});
/** The warm light: small bells, one after the other. */
const shine = memo(() =>
  make(1.3, (t) =>
    [81, 88, 93, 100].reduce((sum, note, k) => {
      const since = t - k * 0.055;
      if (since < 0) return sum;
      return sum + Math.sin(TAU * hz(note) * since) * Math.exp(-4.2 * since) * (0.42 - 0.07 * k);
    }, 0),
  ),
);

/** The sets of effects (ADR 0050): the same moments, another character. */
export const soundKitSchema = z.enum(["classic", "film", "digital"]);
export type SoundKit = z.infer<typeof soundKitSchema>;

/** How the panel names them. */
export const SOUND_KIT_LABELS: Record<SoundKit, { name: string; hint: string }> = {
  classic: { name: "Clásico", hint: "Golpes suaves, aire en las entradas y «pops» cortos." },
  film: { name: "Cine", hint: "Graves hondos y barridos oscuros, como un tráiler." },
  digital: { name: "Digital", hint: "Pitidos y barridos electrónicos, como una pantalla." },
};

type Voices = {
  hit: () => Float32Array;
  pop: () => Float32Array;
  tick: () => Float32Array;
  whoosh: (seconds: number) => Float32Array;
  key: (which: number) => Float32Array;
};

const filmVoices: Voices = {
  hit: memo(() => {
    const dust = sweep(
      1.3,
      (p) => 900 * (1 - p) ** 2 + 120,
      (p) => Math.exp(-6 * p),
      81,
      0.7,
    );
    return dust.map((v, i) => {
      const t = i / SOUND_RATE;
      const phase = TAU * (31 * t + (85 / 10) * (1 - Math.exp(-10 * t)));
      const tail = Math.min(1, (1.3 - t) / 0.1);
      return (Math.tanh(1.9 * Math.sin(phase)) * Math.exp(-3.2 * t) + 0.25 * v) * tail * 0.9;
    });
  }),
  pop: memo(() =>
    make(0.2, (t) => {
      const phase = TAU * (75 * t + (90 / 30) * (1 - Math.exp(-30 * t)));
      return Math.sin(phase) * Math.exp(-19 * t) * Math.min(1, t / 0.002);
    }),
  ),
  tick: memo(() =>
    make(0.16, (t) => {
      const knock = (at: number, f: number) =>
        t < at ? 0 : Math.sin(TAU * f * (t - at)) * Math.exp(-48 * (t - at));
      return knock(0, 420) * 0.8 + knock(0.06, 610) * 0.9;
    }),
  ),
  whoosh: memo((seconds: number) =>
    sweep(
      seconds,
      (p) => 180 + 1500 * Math.sin(Math.PI * Math.min(1, p * 1.1)) ** 2,
      (p) => 1.6 * Math.sin(Math.PI * p) ** 1.6,
      83,
      0.6,
    ),
  ),
  key,
};

const digitalVoices: Voices = {
  hit: memo(() =>
    make(0.45, (t) => {
      const phase = TAU * (55 * t + (420 / 24) * (1 - Math.exp(-24 * t)));
      const buzz = Math.sin(phase) + 0.33 * Math.sin(3 * phase) + 0.2 * Math.sin(5 * phase);
      return Math.tanh(1.2 * buzz) * Math.exp(-8 * t) * Math.min(1, t / 0.001) * 0.85;
    }),
  ),
  pop: memo(() =>
    make(0.1, (t) => {
      const f = t < 0.035 ? 880 : 1320;
      return Math.sin(TAU * f * t) * Math.exp(-26 * t) * Math.min(1, t / 0.001) * 0.7;
    }),
  ),
  tick: memo(() =>
    make(0.15, (t) => {
      const beep = (at: number, f: number) =>
        t < at ? 0 : Math.sin(TAU * f * (t - at)) * Math.exp(-45 * (t - at));
      return (beep(0, 1175) + beep(0.06, 1760)) * 0.6;
    }),
  ),
  whoosh: memo((seconds: number) => {
    const air = sweep(
      seconds,
      (p) => 900 + 5200 * p,
      (p) => Math.sin(Math.PI * p) ** 2,
      89,
      0.45,
    );
    return air.map((v, i) => {
      const t = i / SOUND_RATE;
      const p = t / seconds;
      const tone = Math.sin(TAU * (260 * t + (900 / (2 * seconds)) * t * t));
      return 0.7 * v + 0.28 * tone * Math.sin(Math.PI * p) ** 2;
    });
  }),
  key: memo((which: number) =>
    make(0.035, (t) => {
      const f = 1250 + 140 * which;
      return Math.sin(TAU * f * t) * Math.exp(-110 * t) * Math.min(1, t / 0.001) * 0.8;
    }),
  ),
};

const KITS: Record<SoundKit, Voices> = {
  classic: { hit, pop, tick, whoosh, key },
  film: filmVoices,
  digital: digitalVoices,
};

/** One effect: what, when (seconds), how loud and on which side. */
export type SoundCue =
  | {
      kind: "hit" | "pop" | "tick" | "boom" | "punch" | "shine";
      at: number;
      gain: number;
      pan: number;
    }
  /** `which`: one of the four keys. */
  | { kind: "key"; at: number; gain: number; pan: number; which: number }
  | {
      kind: "whoosh" | "riser" | "ending" | "scratch" | "stroke";
      at: number;
      gain: number;
      pan: number;
      seconds: number;
    };

function soundOf(cue: SoundCue, kit: Voices): Float32Array {
  switch (cue.kind) {
    case "hit":
      return kit.hit();
    case "pop":
      return kit.pop();
    case "tick":
      return kit.tick();
    case "key":
      return kit.key(cue.which);
    case "whoosh":
      return kit.whoosh(cue.seconds);
    case "boom":
      return boom();
    case "punch":
      return punch();
    case "shine":
      return shine();
    case "stroke":
      return stroke(cue.seconds);
    case "riser":
      return riser(cue.seconds);
    case "scratch":
      return scratch(cue.seconds);
    case "ending":
      return ending(cue.seconds);
  }
}

export function makeEffects(
  cues: readonly SoundCue[],
  seconds: number,
  kit: SoundKit = "classic",
): Sound {
  const out = blank(seconds);
  for (const cue of cues) add(out, soundOf(cue, KITS[kit]), cue.at, cue.gain, cue.pan);
  return out;
}

/** A WAV file (stereo, 16 bits), with its loudest point at `peak` if given. */
export function wavBytes(sound: Sound, peak: number | null = null): Uint8Array<ArrayBuffer> {
  const n = sound.left.length;
  let top = 0;
  for (let i = 0; i < n; i++) {
    top = Math.max(top, Math.abs(sound.left[i] as number), Math.abs(sound.right[i] as number));
  }
  const gain = peak === null ? 1 : peak / (top || 1);
  const bytes = new Uint8Array(44 + n * 4);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + n * 4, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, SOUND_RATE, true);
  view.setUint32(28, SOUND_RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, n * 4, true);
  const sample = (v: number) => Math.round(Math.max(-1, Math.min(1, v * gain)) * 32767);
  for (let i = 0; i < n; i++) {
    view.setInt16(44 + i * 4, sample(sound.left[i] as number), true);
    view.setInt16(46 + i * 4, sample(sound.right[i] as number), true);
  }
  return bytes;
}

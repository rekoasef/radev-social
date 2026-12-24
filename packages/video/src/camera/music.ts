// The music of an on-camera video (ADR 0037, C4c; ADR 0052, B5), made by code: nobody's rights, no
// paid services. Each track is its tempo, its chords and what plays in a bar; when the rhythm comes
// in, stops and ends is the same for all. No I/O.
import { z } from "zod";
import { add, blank, hz, make, memo, SOUND_RATE, type Sound, seeded, sweep, TAU } from "./synth";

export const musicTrackSchema = z.enum([
  "groove",
  "house",
  "sunny",
  "epic",
  "calm",
  "tension",
  "trap",
]);
export type MusicTrack = z.infer<typeof musicTrackSchema>;

/** How the panel names them, and what the AI reads to choose one. */
export const MUSIC_TRACK_LABELS: Record<MusicTrack, { name: string; hint: string }> = {
  groove: { name: "Hip hop", hint: "Lento y relajado, con piano eléctrico." },
  house: { name: "Electrónica", hint: "Rápida y con empuje, para una promo o algo con energía." },
  sunny: { name: "Alegre", hint: "Cuerdas pulsadas y palmas, liviana y simpática." },
  epic: { name: "Épica", hint: "Tambores graves y cuerdas que insisten, como un tráiler." },
  calm: { name: "Tranquila", hint: "Notas largas y piano suelto, casi sin ritmo." },
  tension: { name: "Suspenso", hint: "Un pulso grave y un reloj: algo está por pasar." },
  trap: { name: "Urbana", hint: "Bajo profundo y platillos rápidos, con campanas." },
};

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

const BEAT = 60 / 88;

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

// --- The other tracks (ADR 0052, B5)
type Random = () => number;
type Track = {
  /** Seconds of a beat; four in a bar. */
  beat: number;
  /** After this many bars it starts again. */
  bars: number;
  bar(to: Sound, at: number, n: number, drums: boolean, random: Random): void;
  /** How loud it is next to the others with the same peak: measured, so that all sound the same. */
  level: number;
  /** The chord that stays under the end card, in the track's own key. */
  ending: readonly number[];
  /** What stays when the rhythm stops (the end card). */
  last(to: Sound, at: number): void;
};

/** A few harmonics of a note, each one quieter, with its own way to come in and to fade. */
const tone = (
  midi: number,
  seconds: number,
  {
    harmonics,
    bright,
    attack,
    decay,
    detune = 0,
  }: {
    harmonics: number;
    /** How strong the high ones are, from 0 to 1. */
    bright: number;
    attack: number;
    /** How fast it fades: 0, it stays. The high harmonics always go first. */
    decay: number;
    /** A second voice this far apart, in parts of the frequency: wider, as many strings. */
    detune?: number;
  },
) => {
  const f = hz(midi);
  const voices = detune > 0 ? [f * (1 - detune), f * (1 + detune)] : [f];
  const samples = Math.round(seconds * SOUND_RATE);
  const out = new Float32Array(samples);
  // Each harmonic turns and fades a step per sample: many times faster than a sine for each one,
  // and the panel makes this while somebody edits.
  for (let k = 1; k <= harmonics && f * k < 9000; k++) {
    const fade = Math.exp((-decay * (1 + 0.45 * (k - 1))) / SOUND_RATE);
    for (const voice of voices) {
      const cos = Math.cos((TAU * voice * k) / SOUND_RATE);
      const sin = Math.sin((TAU * voice * k) / SOUND_RATE);
      const loud = bright ** (k - 1) / k ** 0.5 / voices.length;
      let x = Math.cos(k) * loud;
      let y = Math.sin(k) * loud;
      for (let i = 0; i < samples; i++) {
        out[i] = (out[i] as number) + y;
        const next = (x * cos - y * sin) * fade;
        y = (y * cos + x * sin) * fade;
        x = next;
      }
    }
  }
  const leave = Math.min(0.25, seconds / 3);
  for (let i = 0; i < samples; i++) {
    const t = i / SOUND_RATE;
    out[i] = (out[i] as number) * Math.min(1, t / attack, Math.max(0, seconds - t) / leave);
  }
  return out;
};
const pluck = memo((midi: number, seconds: number) =>
  tone(midi, seconds, { harmonics: 7, bright: 0.62, attack: 0.003, decay: 5 }),
);
const stab = memo((midi: number, seconds: number) =>
  tone(midi, seconds, { harmonics: 8, bright: 0.75, attack: 0.004, decay: 6, detune: 0.004 }),
);
const pad = memo((midi: number, seconds: number) =>
  tone(midi, seconds, { harmonics: 4, bright: 0.42, attack: 0.45, decay: 0.12, detune: 0.003 }),
);
const strings = memo((midi: number, seconds: number) =>
  tone(midi, seconds, { harmonics: 9, bright: 0.72, attack: 0.018, decay: 3.2, detune: 0.003 }),
);
const bell = memo((midi: number, seconds: number) =>
  make(seconds, (t) => {
    const f = hz(midi);
    const ring = 1.4 * Math.exp(-6 * t) * Math.sin(TAU * f * 3.5 * t);
    return (
      Math.sin(TAU * f * t + ring) * Math.exp(-3 * t) * Math.min(1, t / 0.002, (seconds - t) / 0.05)
    );
  }),
);
/** A long low note that slides down into place, with some grit so that a phone plays it too. */
const deep = memo((midi: number, seconds: number) =>
  make(seconds, (t) => {
    const f = hz(midi);
    const phase = TAU * (f * t + ((1.4 * f) / 45) * (1 - Math.exp(-45 * t)));
    return (
      Math.tanh(2.4 * Math.sin(phase)) *
      Math.exp(-1.5 * t) *
      Math.min(1, t / 0.003, Math.max(0, seconds - t) / 0.05)
    );
  }),
);
const clap = memo(() => {
  const hands = sweep(
    0.22,
    () => 1500,
    () => 1,
    31,
    0.9,
  );
  // Several hands, never at once.
  return hands.map((v, i) => {
    const t = i / SOUND_RATE;
    const early = [0, 0.011, 0.022].reduce(
      (sum, at) => sum + (t >= at && t < at + 0.011 ? Math.exp(-260 * (t - at)) : 0),
      0,
    );
    return v * (t < 0.03 ? early : Math.exp(-20 * (t - 0.03)));
  });
});
const drum = memo((midi: number) => {
  const skin = sweep(
    0.9,
    (p) => 700 * (1 - p) ** 3 + 90,
    (p) => Math.exp(-14 * p),
    37,
    0.8,
  );
  return skin.map((v, i) => {
    const t = i / SOUND_RATE;
    const f = hz(midi);
    const phase = TAU * (f * t + (f / 30) * (1 - Math.exp(-30 * t)));
    return Math.tanh(1.8 * Math.sin(phase)) * Math.exp(-5 * t) * Math.min(1, t / 0.002) + 0.5 * v;
  });
});
const clock = memo((high: boolean) =>
  make(0.05, (t) => Math.sin(TAU * (high ? 2300 : 1750) * t) * Math.exp(-130 * t)),
);

/** Some notes at once, spread from one side to the other. */
const chord = (
  to: Sound,
  voice: (midi: number, seconds: number) => Float32Array,
  notes: readonly number[],
  at: number,
  seconds: number,
  gain: number,
  apart = 0,
) => {
  notes.forEach((note, k) => {
    const side = notes.length > 1 ? (k / (notes.length - 1)) * 2 - 1 : 0;
    add(to, voice(note, seconds), at + k * apart, gain, side * 0.35);
  });
};
const pick = <T>(list: readonly T[], n: number): T => list[n % list.length] as T;

type Harmony = { notes: readonly number[]; root: number };
/** Am7 · Fmaj7 · C · G */
const HOUSE: readonly Harmony[] = [
  { notes: [60, 64, 67, 69], root: 33 },
  { notes: [60, 64, 65, 69], root: 29 },
  { notes: [60, 64, 67, 72], root: 36 },
  { notes: [59, 62, 67, 71], root: 31 },
];
/** C · G · Am · F */
const SUNNY: readonly Harmony[] = [
  { notes: [60, 64, 67, 72], root: 36 },
  { notes: [59, 62, 67, 74], root: 31 },
  { notes: [60, 64, 69, 72], root: 33 },
  { notes: [60, 65, 69, 72], root: 29 },
];
/** Dm · B♭ · F · C */
const EPIC: readonly Harmony[] = [
  { notes: [50, 57, 62, 65], root: 38 },
  { notes: [50, 58, 62, 65], root: 34 },
  { notes: [53, 57, 60, 65], root: 29 },
  { notes: [52, 55, 60, 64], root: 36 },
];
/** Cmaj9 · Am9 · Fmaj9 · Gsus */
const CALM: readonly Harmony[] = [
  { notes: [52, 55, 59, 62], root: 36 },
  { notes: [52, 55, 59, 60], root: 33 },
  { notes: [53, 57, 60, 64], root: 29 },
  { notes: [50, 55, 60, 62], root: 31 },
];
/** Em · Em · F · Em: the half step is what makes it uneasy. */
const TENSION: readonly Harmony[] = [
  { notes: [52, 55, 59], root: 28 },
  { notes: [52, 55, 60], root: 28 },
  { notes: [53, 57, 60], root: 29 },
  { notes: [52, 55, 59], root: 28 },
];
/** Cm · A♭ · Fm · G */
const TRAP: readonly Harmony[] = [
  { notes: [60, 63, 67], root: 36 },
  { notes: [60, 63, 68], root: 32 },
  { notes: [60, 65, 68], root: 29 },
  { notes: [59, 62, 67], root: 31 },
];

const beatOf = (bpm: number) => 60 / bpm;

const TRACKS: Record<MusicTrack, Track> = {
  groove: {
    beat: BEAT,
    bars: CHORDS.length,
    level: 1,
    ending: [45, 57, 60, 64, 71],
    bar,
    last(to, at) {
      CHORDS[0].notes.forEach((note, k) => {
        add(to, piano(note, 3), at + k * 0.018, 0.15, (k - 2) * 0.2);
      });
      add(to, bass(CHORDS[0].root, 2.2), at, 0.4);
    },
  },
  house: {
    beat: beatOf(122),
    bars: 4,
    level: 0.6,
    ending: [45, 57, 60, 64, 67],
    bar(to, at, n, drums, random) {
      const beat = this.beat;
      const { notes, root } = pick(HOUSE, n);
      // Off the beat, as the genre asks.
      for (const [when, gain] of drums
        ? ([
            [0.75, 0.07],
            [1.5, 0.08],
            [2.75, 0.07],
            [3.5, 0.06],
          ] as const)
        : ([[0, 0.09]] as const)) {
        chord(to, stab, notes, at + when * beat, drums ? 0.32 : beat * 3.6, gain);
      }
      if (!drums) return;
      for (let k = 0; k < 4; k++) {
        add(to, kick(), at + k * beat, 0.62);
        add(to, hat(true), at + (k + 0.5) * beat, 0.13, 0.2);
        for (const s of [0.25, 0.75]) {
          add(to, hat(false), at + (k + s) * beat, 0.05 + 0.03 * random(), -0.25);
        }
        // The bass leaves room for the kick.
        add(to, bass(root, beat * 0.42), at + (k + 0.5) * beat, 0.32);
      }
      for (const k of [1, 3]) add(to, clap(), at + k * beat, 0.34);
      if (n % 2) add(to, bass(root + 12, beat * 0.2), at + 3.75 * beat, 0.22);
    },
    last(to, at) {
      chord(to, stab, HOUSE[0]?.notes ?? [], at, 2.6, 0.1, 0.012);
      add(to, bass(33, 2.2), at, 0.4);
    },
  },
  sunny: {
    beat: beatOf(106),
    bars: 4,
    level: 0.89,
    ending: [48, 60, 64, 67, 76],
    bar(to, at, n, drums, random) {
      const beat = this.beat;
      const { notes, root } = pick(SUNNY, n);
      const human = () => (random() - 0.5) * 0.01;
      // Down and up, as a small guitar.
      for (const [when, gain, up] of [
        [0, 0.13, 0],
        [1, 0.09, 0],
        [1.5, 0.08, 1],
        [2.5, 0.09, 1],
        [3, 0.1, 0],
        [3.5, 0.07, 1],
      ] as const) {
        const order = up ? [...notes].reverse() : notes;
        chord(to, pluck, order, at + when * beat + human(), beat * 1.1, gain, 0.014);
      }
      if (!drums) return;
      const tune = pick(
        [
          [76, 79, 76],
          [74, 79, 74],
          [76, 72, 76],
          [77, 76, 72],
        ] as const,
        n,
      );
      tune.forEach((note, k) => {
        add(to, bell(note, 0.6), at + ([0.5, 2, 3][k] ?? 0) * beat, 0.09, 0.3);
      });
      for (const k of [0, 2]) add(to, kick(), at + k * beat, 0.5);
      add(to, kick(), at + 2.5 * beat, 0.3);
      for (const k of [1, 3]) add(to, clap(), at + k * beat + human(), 0.36);
      for (let k = 0; k < 8; k++) {
        add(to, hat(false), at + (k / 2) * beat + human(), k % 2 ? 0.12 : 0.07, 0.25);
      }
      for (const [when, step] of [
        [0, 0],
        [1.5, 0],
        [2, 7],
        [3, 12],
      ] as const) {
        add(to, bass(root + step, beat * 0.8), at + when * beat, 0.28);
      }
    },
    last(to, at) {
      chord(to, pluck, [60, 64, 67, 72, 76], at, 2.4, 0.16, 0.03);
      add(to, bass(36, 2), at, 0.36);
    },
  },
  epic: {
    beat: beatOf(92),
    bars: 4,
    level: 1,
    ending: [38, 50, 57, 62, 65],
    bar(to, at, n, drums, random) {
      const beat = this.beat;
      const { notes, root } = pick(EPIC, n);
      chord(to, pad, notes, at, beat * 4.4, 0.085);
      add(to, pad(root, beat * 4.4), at, 0.13);
      if (!drums) return;
      // The strings insist on the same notes, louder on the beat.
      const [low, , mid, high] = notes as readonly [number, number, number, number];
      const run = [mid, low + 12, high, low + 12, mid, low + 12, high, mid + 12];
      for (let k = 0; k < 16; k++) {
        const loud = k % 4 === 0 ? 0.13 : k % 2 ? 0.065 : 0.085;
        add(to, strings(pick(run, k), 0.3), at + (k / 4) * beat, loud, k % 2 ? 0.3 : -0.3);
      }
      for (const [when, note, gain] of [
        [0, 33, 0.62],
        [1.5, 38, 0.34],
        [2, 33, 0.5],
        [3, 38, 0.36],
        [3.5, 40, 0.4],
      ] as const) {
        add(to, drum(note), at + when * beat, gain * (0.93 + 0.14 * random()));
      }
      if (n % 4 === 3) {
        for (const k of [0, 1, 2]) add(to, drum(43 - k * 2), at + (3 + k / 3) * beat, 0.3);
      }
    },
    last(to, at) {
      chord(to, strings, [50, 57, 62, 65, 69], at, 3, 0.13);
      chord(to, pad, [50, 57, 62], at, 3, 0.08);
      add(to, drum(33), at, 0.8);
    },
  },
  calm: {
    beat: beatOf(74),
    bars: 4,
    level: 0.9,
    ending: [36, 48, 55, 64, 71],
    bar(to, at, n, drums, random) {
      const beat = this.beat;
      const { notes, root } = pick(CALM, n);
      const human = () => (random() - 0.5) * 0.02;
      chord(to, pad, notes, at, beat * 4.6, 0.1);
      const tune = pick(
        [
          [71, 67, 74],
          [72, 71, 64],
          [69, 72, 67],
          [74, 72, 67],
        ] as const,
        n,
      );
      tune.forEach((note, k) => {
        const when = ([0, 1.5, 2.5][k] ?? 0) * beat + human();
        add(to, piano(note, beat * 2.2), at + when, k ? 0.085 : 0.11, (k - 1) * 0.3);
      });
      add(to, bass(root, beat * 3.2), at, 0.2);
      if (!drums) return;
      // Barely a pulse.
      for (const k of [0, 2]) add(to, kick(), at + k * beat, 0.24);
      for (let k = 0; k < 8; k++) {
        add(to, hat(false), at + (k / 2) * beat + human(), k % 2 ? 0.06 : 0.035, 0.3);
      }
    },
    last(to, at) {
      chord(to, piano, [48, 55, 59, 64, 67], at, 3, 0.13, 0.05);
      add(to, bass(36, 2.4), at, 0.24);
    },
  },
  tension: {
    beat: beatOf(100),
    bars: 4,
    level: 0.86,
    ending: [40, 52, 55, 59, 64],
    bar(to, at, n, drums, random) {
      const beat = this.beat;
      const { notes, root } = pick(TENSION, n);
      chord(to, pad, notes, at, beat * 4.4, 0.1);
      for (let k = 0; k < 4; k++) add(to, clock(k % 2 === 0), at + k * beat, 0.12, 0.35);
      if (n % 2 === 1) add(to, bell(83, 1.4), at + 2 * beat, 0.05, -0.4);
      if (!drums) return;
      for (let k = 0; k < 8; k++) {
        const gain = k % 4 === 0 ? 0.36 : 0.25;
        add(to, strings(root + 12, beat * 0.42), at + (k / 2) * beat, gain * 0.6, 0);
        add(to, bass(root + 12, beat * 0.4), at + (k / 2) * beat, gain);
      }
      add(to, drum(31), at, 0.52);
      add(to, drum(31), at + 2.5 * beat, 0.3);
      for (let k = 0; k < 16; k++) {
        add(to, hat(false), at + (k / 4) * beat, 0.03 + 0.045 * random(), -0.3);
      }
    },
    last(to, at) {
      chord(to, pad, [40, 52, 55, 59], at, 3, 0.16);
      add(to, drum(28), at, 0.85);
    },
  },
  trap: {
    beat: beatOf(140),
    bars: 8,
    level: 1,
    ending: [36, 48, 60, 63, 67],
    bar(to, at, n, drums, random) {
      const beat = this.beat;
      // Half time: each chord takes two bars.
      const { notes, root } = pick(TRAP, Math.floor(n / 2));
      const second = n % 2 === 1;
      const [a, b, c] = notes as readonly [number, number, number];
      const tune = second ? [c, b, a, b] : [a + 12, c, b, c];
      tune.forEach((note, k) => {
        add(to, bell(note + 12, 1), at + k * beat, 0.11, k % 2 ? 0.35 : -0.35);
      });
      if (!second) chord(to, pad, notes, at, beat * 8.3, 0.06);
      if (!drums) return;
      if (second) {
        add(to, deep(root, beat * 1.4), at + 1.5 * beat, 0.4);
        add(to, kick(), at + 1.5 * beat, 0.5);
      } else {
        add(to, deep(root, beat * 2.6), at, 0.46);
        add(to, kick(), at, 0.6);
        add(to, kick(), at + 3.5 * beat, 0.42);
      }
      add(to, clap(), at + 2 * beat, 0.44);
      add(to, snare(), at + 2 * beat, 0.22);
      for (let k = 0; k < 8; k++) {
        add(
          to,
          hat(false),
          at + (k / 2) * beat,
          (k % 2 ? 0.11 : 0.15) * (0.9 + 0.2 * random()),
          0.2,
        );
      }
      // The roll of the hats, once every two bars.
      if (second) {
        for (let k = 0; k < 6; k++)
          add(to, hat(false), at + (3 + k / 6) * beat, 0.06 + k * 0.015, 0.2);
      }
    },
    last(to, at) {
      chord(to, bell, [60, 67, 72, 75], at, 2.6, 0.14, 0.03);
      add(to, deep(36, 2.4), at, 0.5);
    },
  },
};

/** Where the music changes, in seconds of the video. */
export type MusicPlan = {
  seconds: number;
  /** Where the rhythm comes in (before it, only the chords). */
  beatAt: number;
  /** Seconds without music, or null; the rhythm comes back right at its end. */
  silence: { from: number; to: number } | null;
  /** Where the rhythm stops and one last chord stays (the end card); null: it goes on. */
  stopAt: number | null;
  /** Which one; none: the one there always was. */
  track?: MusicTrack;
};

/** The chord under the end card, in the key of a track. */
export const musicEnding = (track: MusicTrack): readonly number[] => TRACKS[track].ending;

/** The loudest point of the code's music in its file (its level in the mix is the volume). */
const MUSIC_PEAK = 0.8;
export const musicPeak = (track: MusicTrack = "groove"): number => MUSIC_PEAK * TRACKS[track].level;

/** The music of a video: every entrance falls exactly on the first beat of a bar. */
export function makeMusic({
  seconds,
  beatAt,
  silence,
  stopAt,
  track: name = "groove",
}: MusicPlan): Sound {
  const track = TRACKS[name];
  const long = track.beat * 4;
  const out = blank(seconds);
  const random = seeded(7);
  const section = (from: number, to: number, start: number, drums: boolean, first: number) => {
    if (to <= from) return;
    const layer = blank(seconds);
    for (let n = 0, at = start; at < to; n++, at += long)
      track.bar(layer, at, first + n, drums, random);
    const a = Math.round(from * SOUND_RATE);
    const b = Math.round(to * SOUND_RATE);
    for (let i = Math.max(0, a); i < Math.min(b, out.left.length); i++) {
      // Enters on its beat and leaves in 30 ms.
      const edge = Math.min(1, (b - i) / (0.03 * SOUND_RATE), (i - a + 1) / (0.002 * SOUND_RATE));
      out.left[i] = (out.left[i] as number) + (layer.left[i] as number) * edge;
      out.right[i] = (out.right[i] as number) + (layer.right[i] as number) * edge;
    }
  };
  const intro = Math.ceil(beatAt / long);
  section(0, beatAt, beatAt - intro * long, false, track.bars * 64 - intro);
  const end = stopAt ?? seconds;
  section(beatAt, Math.min(silence?.from ?? end, end), beatAt, true, 0);
  if (silence) section(silence.to, end, silence.to, true, 0);
  if (stopAt !== null) track.last(out, stopAt);
  return out;
}

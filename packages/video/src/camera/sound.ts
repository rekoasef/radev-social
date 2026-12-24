// The effects of an on-camera video (ADR 0037, C4c), made by code as in the real test
// (spikes/video-camera, `sound.ts`): nobody's rights, no paid services. The music is in
// `music.ts`. No I/O: the panel turns it into a file in the browser and the worker writes it before the render, from the same numbers.
import { z } from "zod";

import { add, blank, hz, make, memo, SOUND_RATE, type Sound, seeded, sweep, TAU } from "./synth";

export { SOUND_RATE, type Sound } from "./synth";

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
const ending = memo((seconds: number, ...notes: number[]) =>
  make(
    seconds,
    (t) =>
      notes.reduce(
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
      kind: "whoosh" | "riser" | "scratch" | "stroke";
      at: number;
      gain: number;
      pan: number;
      seconds: number;
    }
  /** `notes`: in the key of the music. */
  | {
      kind: "ending";
      at: number;
      gain: number;
      pan: number;
      seconds: number;
      notes: readonly number[];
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
      return ending(cue.seconds, ...cue.notes);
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

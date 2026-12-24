import { describe, expect, it } from "vitest";
import { EDIT_FPS } from "../edits/framing";
import { cutPieces, wordFrame } from "./cut";
import { beatWord, cameraBeatWord, cameraSoundMake, musicDuck } from "./mix";
import { makeMusic, musicEnding, musicPeak, musicTrackSchema } from "./music";
import type { CameraPlanDoc } from "./plan";
import { makeEffects, SOUND_RATE, type SoundCue, soundKitSchema, wavBytes } from "./sound";

/** Phrases of one word per half second, with a second of pause between them. */
function talk(...phrases: string[]) {
  let id = 0;
  let at = 1;
  const placed = phrases.map((text) => {
    const start = at;
    const words = text.split(" ").map((word) => {
      const from = at;
      at += 0.5;
      return { id: id++, word, start: from, end: at };
    });
    const end = at;
    at += 1;
    return { start, end, words };
  });
  return { seconds: at, phrases: placed };
}

// Words 0-3, 4-7, 8-11.
const said = talk("hola esto es asi", "y esto otro es", "pero que pasa ahora");
const plan = (sound?: CameraPlanDoc["sound"]) => ({
  pieces: [
    { first: 0, last: 3, why: "" },
    { first: 4, last: 7, why: "" },
    { first: 8, last: 11, why: "" },
  ],
  sound,
});
const settings = {
  beatAt: null,
  silence: null,
  music: true,
  volume: 0.5,
  effects: true,
  takes: true,
};
const pieces = cutPieces(said, plan().pieces);
const talkFrames = pieces.reduce((sum, p) => sum + p.frames, 0);
const make = (over: Partial<Parameters<typeof cameraSoundMake>[0]> = {}) =>
  cameraSoundMake({
    plan: plan(settings),
    transcript: said,
    pieces,
    covers: [],
    signs: [],
    steps: null,
    compare: null,
    closing: null,
    strong: [],
    frames: talkFrames,
    uploaded: false,
    ...over,
  });
const second = (id: number, edge: "start" | "end" = "start") =>
  (wordFrame(said, pieces, id, edge) ?? 0) / 30;

describe("the music of an on-camera video", () => {
  it("brings the rhythm in on the second piece unless a kept word was chosen", () => {
    expect(cameraBeatWord(plan())).toBe(4);
    expect(beatWord(plan({ ...settings, beatAt: 9 }))).toBe(9);
    expect(beatWord(plan({ ...settings, beatAt: 40 }))).toBe(4);
    expect(make().music?.beatAt).toBeCloseTo(second(4));
  });

  it("leaves a silence until the next piece, and stops on the end card with one chord", () => {
    const quiet = make({
      plan: plan({ ...settings, silence: { first: 8, last: 9 } }),
      closing: { from: talkFrames, frames: 81 },
      frames: talkFrames + 81,
    });
    expect(quiet.music?.silence?.from).toBeCloseTo(second(8));
    // Nothing comes after the last piece: the music stays out until the talk ends.
    expect(quiet.music?.silence?.to).toBeCloseTo(talkFrames / 30);
    expect(quiet.music?.stopAt).toBeCloseTo((talkFrames + 7) / 30);
    expect(quiet.effects?.map((c) => c.kind)).toEqual([
      "hit",
      "hit",
      "riser",
      "hit",
      "whoosh",
      "hit",
      "ending",
    ]);
  });

  it("makes no music of its own with uploaded music or with it off, and no effects when off", () => {
    expect(make({ uploaded: true }).music).toBeNull();
    expect(make({ uploaded: true }).effects?.some((c) => c.kind === "ending")).toBe(false);
    expect(make({ plan: plan({ ...settings, music: false }) }).music).toBeNull();
    expect(make({ plan: plan({ ...settings, effects: false }) }).effects).toBeNull();
  });

  it("puts a whoosh on each take that comes in, a hit on a flash, and a pop on strong words", () => {
    const cues = make({
      covers: [
        { from: 60, frames: 30, enter: "whip" },
        { from: 90, frames: 30, enter: "flash" },
        { from: 120, frames: 30, enter: "none" },
      ],
      signs: [{ from: 200, frames: 60 }],
      strong: [3.2],
    }).effects;
    const kinds = cues?.map((c) => `${c.kind}@${c.at.toFixed(2)}`);
    expect(kinds).toEqual([
      "hit@0.00",
      `hit@${second(4).toFixed(2)}`,
      "whoosh@1.80",
      "whoosh@2.80",
      "hit@3.00",
      "whoosh@4.80",
      "whoosh@6.57",
      "pop@3.20",
    ]);
  });

  it("types with keys at the pace of the letters, never as a buzz (ADR 0050)", () => {
    const keys = (text: string, frames: number) =>
      (
        make({ motion: "typewriter", texts: [{ text, at: 30, frames, marked: true }] }).effects ??
        []
      ).filter((c) => c.kind === "key");
    expect(keys("a ti", 90).map((c) => Math.round(c.at * EDIT_FPS))).toEqual([30, 32, 34]);
    const long = keys("una frase larga que no llega a escribirse", 30);
    const gaps = long.slice(1).map((c, i) => (c.at - (long[i]?.at ?? 0)) * EDIT_FPS);
    expect(Math.min(...gaps)).toBeGreaterThan(1.99);
  });

  it("marks only the titles that get a stroke, and is quiet with the other motions", () => {
    const texts = [
      { text: "título", at: 0, frames: 90, marked: true },
      { text: "cartel", at: 120, frames: 60, marked: false },
    ];
    const kinds = (motion: "highlight" | "underline" | "jump" | "letters") =>
      make({ motion, texts }).effects?.filter((c) => c.kind === "stroke" || c.kind === "key");
    expect(kinds("highlight")?.map((c) => Math.round(c.at * EDIT_FPS))).toEqual([16]);
    expect(kinds("underline")).toHaveLength(1);
    expect(kinds("jump")).toEqual([]);
    expect(kinds("letters")).toEqual([]);
  });

  it("a word that crashes in sounds when it lands, and letters that change tick until they stop", () => {
    const texts = [{ text: "Lo primero", at: 30, frames: 90, marked: true }];
    const settingsOnly = { plan: plan({ ...settings, music: false }), texts };
    const cues = (motion: "slam" | "decode", kind: string) =>
      (make({ ...settingsOnly, motion }).effects ?? [])
        .filter((c) => c.kind === kind && c.at < 3)
        .map((c) => Math.round(c.at * EDIT_FPS));
    // «Lo» lands without a sound: 2 letters before «primero», and what it takes to fall.
    expect(cues("slam", "pop")).toContain(38);
    expect(cues("decode", "key")).toEqual([30, 34, 38, 42, 46]);
  });

  it("gives each strong effect its sound instead of the pop", () => {
    const cues = make({
      plan: plan({ ...settings, music: false }),
      big: [{ from: 60, frames: 30 }],
      strong: [4],
      accents: [
        { kind: "shake", at: 60, side: 1 },
        { kind: "punch", at: 120, side: 1 },
        { kind: "leak", at: 180, side: 1 },
      ],
    }).effects;
    expect(cues?.map((c) => c.kind)).toEqual(["hit", "boom", "punch", "shine"]);
  });

  it("has three sets, all different and none silent; without one, the classic", () => {
    const cues: SoundCue[] = [
      { kind: "hit", at: 0, gain: 0.5, pan: 0 },
      { kind: "whoosh", at: 0.5, gain: 0.3, pan: 0, seconds: 0.4 },
    ];
    const made = soundKitSchema.options.map((kit) => makeEffects(cues, 1, kit).left);
    for (const sound of made) expect(sound.some((v) => Math.abs(v) > 0.1)).toBe(true);
    expect(new Set(made.map((sound) => sound.slice(0, 2000).join())).size).toBe(3);
    expect(makeEffects(cues, 1).left).toEqual(made[0]);
    expect(make({}).kit).toBe("classic");
    expect(make({ plan: plan({ ...settings, kit: "film" }) }).kit).toBe("film");
  });

  it("puts a whoosh when the list of steps comes in and a tick when each one is ticked", () => {
    const cues = make({
      plan: plan({ ...settings, music: false }),
      steps: { from: 60, frames: 120, items: [{ at: 60 }, { at: 90 }, { at: 120 }] },
    }).effects;
    expect(cues?.map((c) => `${c.kind}@${c.at.toFixed(2)}`)).toEqual([
      "hit@0.00",
      "whoosh@1.90",
      "tick@2.20",
      "tick@3.20",
      "tick@4.20",
    ]);
    const wav = makeEffects([{ kind: "tick", at: 0.1, gain: 0.34, pan: -0.3 }], 1);
    expect(wav.left.some((v) => v !== 0)).toBe(true);
  });

  it("brings each card from its side and hits when the «≠» lands", () => {
    const cues = make({
      plan: plan({ ...settings, music: false }),
      compare: { from: 60, frames: 120, cards: [{ at: 60 }, { at: 90 }], versusAt: 120 },
    }).effects;
    expect(cues?.map((c) => `${c.kind}@${c.at.toFixed(2)}:${c.pan}`)).toEqual([
      "hit@0.00:0",
      "whoosh@1.92:-0.6",
      "whoosh@2.92:0.6",
      "hit@4.00:0",
    ]);
  });

  it("lowers the music while somebody talks and brings it back in the pauses, smoothly", () => {
    const level = musicDuck([{ start: 1, end: 2 }], 120);
    expect(level[0]).toBe(1);
    expect(level[45]).toBeCloseTo(0.3);
    expect(level[110]).toBe(1);
    for (let f = 1; f < level.length; f++) {
      expect(Math.abs((level[f] ?? 0) - (level[f - 1] ?? 0))).toBeLessThan(0.2);
    }
  });

  it("sounds the same every time, and is a WAV that lasts what the video", () => {
    const music = { seconds: 6, beatAt: 2, silence: null, stopAt: null };
    const a = makeMusic(music);
    const b = makeMusic(music);
    expect(a.left.length).toBe(6 * SOUND_RATE);
    expect(a.left).toEqual(b.left);
    // Nothing but chords before the rhythm, drums after it: more energy.
    const energy = (from: number, to: number) => {
      let sum = 0;
      for (let i = from * SOUND_RATE; i < to * SOUND_RATE; i++) sum += (a.left[i] ?? 0) ** 2;
      return sum;
    };
    expect(energy(2, 4)).toBeGreaterThan(energy(0, 2));
    const wav = wavBytes(makeEffects([{ kind: "hit", at: 0.5, gain: 0.5, pan: 0 }], 2), 0.8);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(view.getUint32(24, true)).toBe(SOUND_RATE);
    expect(wav.length).toBe(44 + 2 * SOUND_RATE * 4);
    // Making the music takes the CPU: next to another heavy process, more than the usual 5 s.
  }, 20_000);

  it("the video's track is the one that is made, and the last chord is in its key (ADR 0052)", () => {
    const end = { closing: { from: talkFrames, frames: 81 }, frames: talkFrames + 81 };
    const made = make({ plan: plan({ ...settings, track: "epic" }), ...end });
    expect(made.music?.track).toBe("epic");
    const last = made.effects?.find((c) => c.kind === "ending");
    expect(last).toMatchObject({ notes: musicEnding("epic") });
    expect(make().music?.track).toBe("groove");
  });

  it.each(musicTrackSchema.options)(
    "«%s» comes in, goes quiet and ends when it has to",
    (track) => {
      const music = { seconds: 9, beatAt: 2, silence: { from: 4, to: 5 }, stopAt: 7, track };
      const sound = makeMusic(music);
      const energy = (from: number, to: number) => {
        let sum = 0;
        for (let i = from * SOUND_RATE; i < to * SOUND_RATE; i++) sum += (sound.left[i] ?? 0) ** 2;
        return sum / (to - from);
      };
      expect(sound.left.every(Number.isFinite)).toBe(true);
      expect(energy(0.5, 2)).toBeGreaterThan(0);
      expect(energy(2, 4)).toBeGreaterThan(energy(0, 2));
      expect(energy(4, 5)).toBe(0);
      expect(energy(5, 7)).toBeGreaterThan(0);
      expect(energy(7, 8.5)).toBeGreaterThan(0);
      expect(musicPeak(track)).toBeLessThanOrEqual(0.8);
    },
    20_000,
  );
});

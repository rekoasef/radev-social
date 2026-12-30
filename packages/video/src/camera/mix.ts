// The sound of an on-camera video (ADR 0037, C4c), worked out from the cut as in the real test
// (spikes/video-camera, `build.mts`): where the music changes, which effect goes where and how much
// the music makes room for the voice. The voice is the recording's; the composition mixes the rest.
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import type { CameraAccent } from "./accents";
import { type CutPiece, wordFrame } from "./cut";
import {
  byLetter,
  type CameraMotion,
  closingSpeaks,
  DECODING,
  letterPace,
  lettersIn,
  MARK_AT,
  MARK_FRAMES,
  marksTitle,
  SIGN_LANDS,
  SLAM_FRAMES,
} from "./motion";
import { type MusicPlan, musicEnding } from "./music";
import { type CameraPlanDoc, DEFAULT_CAMERA_SOUND, keptSilence, keptWord } from "./plan";
import type { CoverEnter } from "./shots";
import type { SoundCue, SoundKit } from "./sound";
import type { CameraTransitionCue } from "./transitions";

export type CameraSound = NonNullable<CameraPlanDoc["sound"]>;

/** The sound as the operator left it, or the default. */
export const cameraSoundOf = (plan: Pick<CameraPlanDoc, "sound">): CameraSound =>
  plan.sound ?? DEFAULT_CAMERA_SOUND;

/**
 * Where the rhythm comes in when nobody chose it: at the start of the second piece (a new idea,
 * after the first sentence), or at the first word if there is only one.
 */
export function cameraBeatWord(plan: Pick<CameraPlanDoc, "pieces">): number {
  return (plan.pieces[1] ?? plan.pieces[0])?.first ?? 0;
}

/** The word where the rhythm comes in: the chosen one if it stayed, else the default. */
export function beatWord(plan: Pick<CameraPlanDoc, "pieces" | "sound">): number {
  const chosen = plan.sound?.beatAt;
  return chosen !== null && chosen !== undefined && keptWord(plan, chosen)
    ? chosen
    : cameraBeatWord(plan);
}

/** What the code makes for a video, in seconds of it. Null: that part is off (or uploaded). */
export type CameraSoundMake = {
  seconds: number;
  music: MusicPlan | null;
  effects: SoundCue[] | null;
  /** Which set they are made with (ADR 0050). */
  kit: SoundKit;
};

/** The texts that come in moving (ADR 0048): `at`, the frame where the text itself starts. */
export type SoundingText = { text: string; at: number; frames: number; marked: boolean };

/** The texts of a video that sound as they come in. */
export function soundingTexts(texts: {
  hook: { text: string; frames: number } | null;
  behind: readonly (Frames & { text: string })[];
  signs: readonly (Frames & { text: string })[];
  closing: (Frames & { text: string; logo: string | null }) | null;
}): SoundingText[] {
  const { hook, behind, signs, closing } = texts;
  return [
    ...(hook ? [{ text: hook.text, at: 0, frames: hook.frames, marked: true }] : []),
    ...behind.map((b) => ({ text: b.text, at: b.from, frames: b.frames, marked: false })),
    ...signs.map((s) => ({
      // The number has its own box and is already there.
      text: s.text.replace(/^\d+\.\s*/, ""),
      at: s.from + SIGN_LANDS,
      frames: s.frames,
      marked: false,
    })),
    ...(closing
      ? [
          {
            text: closing.text,
            at: closing.from + closingSpeaks(closing.logo !== null),
            frames: closing.frames,
            marked: true,
          },
        ]
      : []),
  ];
}

/** Keys closer than this (frames) would be a buzz: some letters go without. */
const KEY_GAP = 2;
/** Between two of the letters that change until they are right, in frames. */
const DECODE_GAP = 4;

/** What the texts sound like: the keys of the typewriter, or the stroke that marks a title. */
function textCues(texts: readonly SoundingText[], motion: CameraMotion): SoundCue[] {
  return texts.flatMap((text): SoundCue[] => {
    if (motion === "typewriter") {
      const letters = lettersIn(text.text);
      const pace = letterPace(motion, letters, text.frames);
      const step = Math.max(1, Math.ceil(KEY_GAP / pace - 1e-6));
      return Array.from({ length: Math.ceil(letters / step) }, (_, i) => ({
        kind: "key",
        at: (text.at + i * step * pace) / EDIT_FPS,
        gain: 0.31 + 0.04 * ((i * 7) % 4),
        pan: i % 2 ? 0.12 : -0.12,
        which: (i * 3 + (i >> 2)) % 4,
      }));
    }
    if (motion === "slam") {
      const pace = letterPace(motion, lettersIn(text.text), text.frames);
      let before = 0;
      return text.text.split(/\s+/).flatMap((word): SoundCue[] => {
        const at = (text.at + before * pace + SLAM_FRAMES) / EDIT_FPS;
        before += lettersIn(word);
        // The short words that only join the others land without a sound.
        return lettersIn(word) > 3 ? [{ kind: "pop", at, gain: 0.26, pan: 0 }] : [];
      });
    }
    if (motion === "decode") {
      const letters = lettersIn(text.text);
      const long = letters * letterPace(motion, letters, text.frames) + DECODING;
      return Array.from({ length: Math.ceil(long / DECODE_GAP) }, (_, i) => ({
        kind: "key",
        at: (text.at + i * DECODE_GAP) / EDIT_FPS,
        gain: 0.16,
        pan: i % 2 ? 0.2 : -0.2,
        which: (i * 3) % 4,
      }));
    }
    if (!byLetter(motion) && marksTitle(motion) && text.marked) {
      return [
        {
          kind: "stroke",
          at: (text.at + MARK_AT) / EDIT_FPS,
          gain: 0.4,
          pan: 0,
          seconds: MARK_FRAMES / EDIT_FPS,
        },
      ];
    }
    return [];
  });
}

/** What a transition sounds like: with the video's set of effects, loudest on the change. */
function transitionCues({ kind, at, side }: CameraTransitionCue): SoundCue[] {
  const change = at / EDIT_FPS;
  const whoosh = (gain: number, pan: number, seconds: number): SoundCue => ({
    kind: "whoosh",
    at: Math.max(0, change - seconds / 2),
    gain,
    pan,
    seconds,
  });
  const flat = (
    sound: "hit" | "boom" | "shine" | "tick",
    gain: number,
    when = change,
  ): SoundCue => ({
    kind: sound,
    at: Math.max(0, when),
    gain,
    pan: 0,
  });
  switch (kind) {
    case "sweep":
      return [whoosh(0.32, side * -0.4, 0.36)];
    case "spin":
      return [whoosh(0.36, side * 0.4, 0.46)];
    case "drop":
      return [whoosh(0.3, 0, 0.36), flat("boom", 0.24)];
    case "zoom":
      return [whoosh(0.36, 0, 0.44)];
    case "blur":
      // Barely there, as it is seen.
      return [whoosh(0.14, 0, 0.5)];
    case "flash":
      return [flat("hit", 0.3), flat("shine", 0.2)];
    case "band":
      return [whoosh(0.3, 0, 0.48)];
    case "glitch":
      return [0, 1, 2].map((i) => flat("tick", 0.26 - i * 0.05, change - 0.1 + i * 0.08));
  }
}

/** How loud each part is in the mix (C0's levels). */
export const CAMERA_EFFECTS_VOLUME = 0.7;
export const CAMERA_TAKES_VOLUME = 0.3;

type Frames = { from: number; frames: number };

/**
 * The music's plan and the effects, from the cut placed on the timeline: the rhythm comes in on
 * its word, the silence lasts until the next piece, and with an end card the rhythm stops when the
 * logo lands and one chord stays.
 */
export function cameraSoundMake(input: {
  plan: Pick<CameraPlanDoc, "pieces" | "sound">;
  transcript: Transcript;
  pieces: readonly CutPiece[];
  covers: readonly (Frames & {
    enter: CoverEnter;
    mark?: { at: number } | null;
  })[];
  /** The texts and how they come in (ADR 0048, 0050). */
  texts?: readonly SoundingText[];
  motion?: CameraMotion;
  /** The strong effects of the energetic style (ADR 0049): each one has its sound. */
  accents?: readonly CameraAccent[];
  /** The video's transition, where it goes (ADR 0052). */
  transitions?: readonly CameraTransitionCue[];
  /** The effects were decided one by one (ADR 0053, D3): coming back from a take has no sound of its own. */
  decided?: boolean;
  signs: readonly Frames[];
  /** The free texts (ADR 0053, D3). */
  labels?: readonly Frames[];
  /** The graphics (D5). */
  graphics?: readonly Frames[];
  /** The big words (C7), without the text at the start. */
  big?: readonly Frames[];
  /** The list of steps (C6a): `at`, where each one is named. */
  steps: (Frames & { items: readonly { at: number }[] }) | null;
  /** The comparison (C6b): `at`, where each card comes in. */
  compare: (Frames & { cards: readonly { at: number }[]; versusAt: number | null }) | null;
  closing: (Frames & { over?: boolean }) | null;
  /** The panel (ADR 0054): when it comes, and when each thing on it does. */
  panel?: { runs: readonly Frames[]; entrances: readonly number[] } | null;
  /** What is said, done on the picture (ADR 0054). */
  demos?: readonly (Frames & { kind: "filters" | "light" })[];
  /** The strong words' start, in seconds of the video. */
  strong: readonly number[];
  frames: number;
  /** Music was uploaded: the code makes none, nor the chord of the end. */
  uploaded: boolean;
}): CameraSoundMake {
  const { plan, transcript, pieces } = input;
  const sound = cameraSoundOf(plan);
  const second = (frame: number) => frame / EDIT_FPS;
  const seconds = second(input.frames);
  const talk = pieces.reduce((sum, piece) => sum + piece.frames, 0);

  const beat = second(wordFrame(transcript, pieces, beatWord(plan), "start") ?? 0);
  const quiet = keptSilence(plan, sound.silence);
  let silence: MusicPlan["silence"] = null;
  if (quiet) {
    const from = wordFrame(transcript, pieces, quiet.first, "start");
    const last = wordFrame(transcript, pieces, quiet.last, "end");
    if (from !== null && last !== null) {
      // The rhythm comes back with the next piece.
      const back = pieces.find((p) => p.from >= last)?.from ?? talk;
      if (back > from && from > beat * EDIT_FPS) silence = { from: second(from), to: second(back) };
    }
  }
  // The logo lands here, and the rhythm with it.
  const over = input.closing?.over ?? false;
  const landing = input.closing ? second((over ? input.closing.from : talk) + 7) : null;
  const ownMusic = sound.music && !input.uploaded;
  const track = sound.track ?? "groove";
  const music: MusicPlan | null = ownMusic
    ? { seconds, beatAt: beat, silence, stopAt: landing, track }
    : null;

  const kit = sound.kit ?? "classic";
  if (!sound.effects) return { seconds, music, effects: null, kit };
  const cues: SoundCue[] = [];
  const hit = (at: number, gain: number) => cues.push({ kind: "hit", at, gain, pan: 0 });
  const whoosh = (at: number, gain: number, pan: number, length = 0.42) =>
    cues.push({ kind: "whoosh", at, gain, pan, seconds: length });
  hit(0, 0.5);
  if (ownMusic) hit(beat, 0.4);
  if (ownMusic && silence) {
    // Short and low: it must not cover the question.
    const length = Math.min(0.55, silence.to - silence.from);
    cues.push({ kind: "riser", at: silence.to - length, gain: 0.07, pan: 0, seconds: length });
    hit(silence.to, 0.5);
  }
  for (const [i, cover] of input.covers.entries()) {
    const when = second(cover.from);
    if (cover.enter !== "none" && cover.enter !== "cut")
      whoosh(when - 0.2, cover.enter === "whip" ? 0.42 : 0.2, i % 2 ? 0.4 : -0.4);
    if (cover.enter === "flash") hit(when, 0.45);
    // The marker drawing the circle (C6c).
    if (cover.mark) {
      cues.push({
        kind: "scratch",
        at: second(cover.from + cover.mark.at),
        gain: 0.3,
        pan: 0,
        seconds: 0.42,
      });
    }
  }
  const last = input.covers.at(-1);
  const changes = (frame: number) => (input.transitions ?? []).some((t) => t.at === frame);
  if (
    last &&
    !input.decided &&
    (last.enter !== "cut" || changes(last.from)) &&
    !changes(last.from + last.frames) &&
    last.from + last.frames < talk
  )
    whoosh(second(last.from + last.frames) - 0.2, 0.32, 0);
  for (const transition of input.transitions ?? []) cues.push(...transitionCues(transition));
  for (const accent of input.accents ?? []) {
    const at = second(accent.at);
    if (accent.kind === "sweep") whoosh(at - 0.18, 0.3, accent.side * -0.4, 0.36);
    if (accent.kind === "punch") cues.push({ kind: "punch", at, gain: 0.38, pan: 0 });
    // The light starts a little before it is at its brightest.
    if (accent.kind === "leak") cues.push({ kind: "shine", at: at - 0.1, gain: 0.2, pan: 0.2 });
    // At the very start there is a hit already.
    if (accent.kind === "shake" && accent.at > 0)
      cues.push({ kind: "boom", at, gain: 0.42, pan: 0 });
  }
  const accented = (kind: CameraAccent["kind"], at: number) =>
    (input.accents ?? []).some((a) => a.kind === kind && Math.abs(second(a.at) - at) < 0.1);
  cues.push(...textCues(input.texts ?? [], input.motion ?? "jump"));
  for (const sign of input.signs) whoosh(second(sign.from) - 0.1, 0.26, -0.5, 0.3);
  for (const label of input.labels ?? []) {
    cues.push({ kind: "pop", at: second(label.from), gain: 0.24, pan: 0 });
  }
  for (const graphic of input.graphics ?? []) whoosh(second(graphic.from) - 0.1, 0.3, 0, 0.28);
  for (const word of input.big ?? []) {
    if (accented("shake", second(word.from))) continue;
    cues.push({ kind: "pop", at: second(word.from), gain: 0.32, pan: 0 });
  }
  for (const run of input.panel?.runs ?? []) {
    whoosh(second(run.from) - 0.05, 0.34, 0, 0.4);
    whoosh(second(run.from + run.frames) - 0.3, 0.2, 0, 0.32);
  }
  for (const at of input.panel?.entrances ?? []) {
    cues.push({ kind: "pop", at: second(at), gain: 0.26, pan: 0 });
  }
  for (const demo of input.demos ?? []) {
    if (demo.kind === "light") {
      cues.push({ kind: "shine", at: second(demo.from + demo.frames * 0.45), gain: 0.24, pan: 0 });
    } else {
      for (const i of [0, 1, 2]) {
        cues.push({
          kind: "tick",
          at: second(demo.from + (i * demo.frames) / 3),
          gain: 0.28,
          pan: 0,
        });
      }
    }
  }
  if (input.steps) {
    whoosh(second(input.steps.from) - 0.1, 0.26, -0.5, 0.3);
    // When its tick is drawn, a little after the word (as in C0).
    for (const item of input.steps.items) {
      cues.push({ kind: "tick", at: second(item.at) + 0.2, gain: 0.34, pan: -0.3 });
    }
  }
  if (input.compare) {
    // Each card from its side, and a hit when the «≠» lands (as in C0).
    for (const [i, card] of input.compare.cards.entries()) {
      whoosh(second(card.at) - 0.08, 0.34, i ? 0.6 : -0.6, 0.34);
    }
    if (input.compare.versusAt !== null) hit(second(input.compare.versusAt), 0.4);
  }
  for (const at of input.strong) {
    if (!accented("punch", at)) cues.push({ kind: "pop", at, gain: 0.2, pan: 0 });
  }
  if (landing !== null) {
    // Over the person it goes under what they are still saying.
    whoosh(second((over ? (input.closing?.from ?? 0) : talk) - 12), over ? 0.22 : 0.5, 0, 0.55);
    hit(landing, over ? 0.3 : 0.75);
    if (ownMusic) {
      cues.push({
        kind: "ending",
        at: landing,
        gain: 0.34,
        pan: 0,
        seconds: seconds - landing,
        notes: musicEnding(track),
      });
    }
  }
  return { seconds, music, effects: cues.filter((cue) => cue.at < seconds), kit };
}

/** How much the music lowers while somebody talks, and how fast (frames). */
const DUCKED = 0.3;
const DOWN = 4;
const UP = 10;

/**
 * The music's level on each frame, from 0 to 1: low while a word is said, back up in the pauses,
 * smoothly. Worked out from the words' times instead of listening to the voice (as C0 did with
 * ffmpeg), so the panel and the render sound the same.
 */
export function musicDuck(
  words: readonly { start: number; end: number }[],
  frames: number,
): Float32Array {
  const talking = new Uint8Array(frames);
  for (const word of words) {
    const from = Math.max(0, Math.floor((word.start - 0.1) * EDIT_FPS));
    const to = Math.min(frames, Math.ceil((word.end + 0.15) * EDIT_FPS));
    talking.fill(1, from, to);
  }
  const level = new Float32Array(frames);
  let now = 1;
  for (let f = 0; f < frames; f++) {
    const target = talking[f] ? DUCKED : 1;
    const step = (1 - DUCKED) / (target < now ? DOWN : UP);
    now = target < now ? Math.max(target, now - step) : Math.min(target, now + step);
    level[f] = now;
  }
  return level;
}

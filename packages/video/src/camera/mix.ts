// The sound of an on-camera video (ADR 0037, C4c), worked out from the cut as in the real test
// (spikes/video-camera, `build.mts`): where the music changes, which effect goes where and how much
// the music makes room for the voice. The voice is the recording's; the composition mixes the rest.
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import type { CameraAccent } from "./accents";
import { type CutPiece, wordFrame } from "./cut";
import { type CameraPlanDoc, DEFAULT_CAMERA_SOUND, keptSilence, keptWord } from "./plan";
import type { CoverEnter } from "./shots";
import type { MusicPlan, SoundCue } from "./sound";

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
};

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
  /** The sweeps of the energetic style (ADR 0049) sound as they cross. */
  accents?: readonly CameraAccent[];
  signs: readonly Frames[];
  /** The big words (C7), without the text at the start. */
  big?: readonly Frames[];
  /** The list of steps (C6a): `at`, where each one is named. */
  steps: (Frames & { items: readonly { at: number }[] }) | null;
  /** The comparison (C6b): `at`, where each card comes in. */
  compare: (Frames & { cards: readonly { at: number }[]; versusAt: number | null }) | null;
  closing: Frames | null;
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
  const landing = input.closing ? second(talk + 7) : null;
  const ownMusic = sound.music && !input.uploaded;
  const music: MusicPlan | null = ownMusic
    ? { seconds, beatAt: beat, silence, stopAt: landing }
    : null;

  if (!sound.effects) return { seconds, music, effects: null };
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
  if (last && last.enter !== "cut" && last.from + last.frames < talk)
    whoosh(second(last.from + last.frames) - 0.2, 0.32, 0);
  for (const accent of input.accents ?? []) {
    if (accent.kind === "sweep") whoosh(second(accent.at) - 0.18, 0.3, accent.side * -0.4, 0.36);
  }
  for (const sign of input.signs) whoosh(second(sign.from) - 0.1, 0.26, -0.5, 0.3);
  for (const word of input.big ?? []) {
    cues.push({ kind: "pop", at: second(word.from), gain: 0.32, pan: 0 });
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
  for (const at of input.strong) cues.push({ kind: "pop", at, gain: 0.2, pan: 0 });
  if (landing !== null) {
    whoosh(second(talk - 12), 0.5, 0, 0.55);
    hit(landing, 0.75);
    if (ownMusic) {
      cues.push({ kind: "ending", at: landing, gain: 0.34, pan: 0, seconds: seconds - landing });
    }
  }
  return { seconds, music, effects: cues.filter((cue) => cue.at < seconds) };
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

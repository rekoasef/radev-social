// When each piece and each take of an on-camera cut plays (ADR 0037, C2). The player, the checks and
// the render read the same numbers. Where it cuts comes from the real test (spikes/video-camera):
// Whisper heard every word of the finished cut.
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";

type Range = { first: number; last: number };
type Phrase = Transcript["phrases"][number];

export const phraseOfWord = (transcript: Transcript, id: number): Phrase | undefined =>
  transcript.phrases.find((p) => p.words.some((w) => w.id === id));

/** Air kept around a piece that starts or ends at a pause. */
const BEFORE_PHRASE = 0.08;
const AFTER_PHRASE = 0.12;
/** Where to cut between two words of a phrase (a word starts where the one before ends). */
const BEFORE_WORD = 0.02;
const AFTER_WORD = 0.06;
/** The last piece holds a moment more, if nobody makes a sound. */
const LAST_HOLD = 0.4;

/** A piece of the recording on the video's timeline, in whole frames: image and voice never drift. */
export type CutPiece = Range & {
  /** The frame of the video where it starts. */
  from: number;
  frames: number;
  /** The frame of the recording where it starts. */
  source: number;
};

/** Where the recording that is on a second ends (the only one, or one of several: C10). */
function recordingEnd(transcript: Transcript, second: number): number {
  const part = transcript.parts?.filter((p) => p.from <= second).at(-1);
  return part ? part.from + part.seconds : transcript.seconds;
}

/** The pieces one after the other. Pieces without words in the transcript are skipped. */
export function cutPieces(transcript: Transcript, pieces: readonly Range[]): CutPiece[] {
  const placed: CutPiece[] = [];
  let from = 0;
  for (const [i, piece] of pieces.entries()) {
    const phrase = phraseOfWord(transcript, piece.first);
    const a = phrase?.words.find((w) => w.id === piece.first);
    const b = phrase?.words.find((w) => w.id === piece.last);
    if (!phrase || !a || !b) continue;
    const limit = recordingEnd(transcript, phrase.start);
    const start = phrase.words[0] === a ? phrase.start - BEFORE_PHRASE : a.start + BEFORE_WORD;
    let end = phrase.words.at(-1) === b ? phrase.end + AFTER_PHRASE : b.end + AFTER_WORD;
    if (i === pieces.length - 1) {
      const next = transcript.phrases.find((p) => p.start > phrase.end)?.start;
      // Inside a phrase the next word comes right after: there is nothing to hold.
      if (phrase.words.at(-1) === b) {
        end = Math.max(end, Math.min(end + LAST_HOLD, Math.min(next ?? limit, limit) - 0.05));
      }
    }
    const source = Math.round(Math.max(0, start) * EDIT_FPS);
    const frames = Math.round(Math.min(limit, end) * EDIT_FPS) - source;
    if (frames <= 0) continue;
    placed.push({ first: piece.first, last: piece.last, from, frames, source });
    from += frames;
  }
  return placed;
}

export const cutFrames = (pieces: readonly CutPiece[]) =>
  pieces.reduce((sum, piece) => sum + piece.frames, 0);
export const cutSeconds = (pieces: readonly CutPiece[]) => cutFrames(pieces) / EDIT_FPS;

/** The frame of the video where a word starts or ends, or null if it did not stay. */
export function wordFrame(
  transcript: Transcript,
  pieces: readonly CutPiece[],
  id: number,
  edge: "start" | "end",
): number | null {
  const piece = pieces.find((p) => id >= p.first && id <= p.last);
  const word = phraseOfWord(transcript, id)?.words.find((w) => w.id === id);
  if (!piece || !word) return null;
  const frame = piece.from + Math.round(word[edge] * EDIT_FPS) - piece.source;
  return Math.min(piece.from + piece.frames, Math.max(piece.from, frame));
}

/** Less than this is not seen. */
export const MIN_COVER_SECONDS = 0.7;
/** What a take lasts at least, if there is room. */
const COVER_SECONDS = 0.8;
/** Going back to the person for less than this between two takes looks like a mistake. */
const CHAIN_FRAMES = EDIT_FPS;

/** A take over the image, on the video's timeline. */
export type CutCover = {
  /** Its place in the plan. */
  index: number;
  asset: string;
  from: number;
  frames: number;
  /** The second of the take where it starts. */
  clipFrom: number;
};

/**
 * When each take is seen: over its words, up to the next one if that comes right after, and never
 * past the end of the take or of the video.
 */
export function cutCovers(
  plan: { covers: readonly (Range & { asset: string; from: number })[] },
  transcript: Transcript,
  pieces: readonly CutPiece[],
  clips: readonly { ref: string; seconds: number | null }[],
): CutCover[] {
  const total = cutFrames(pieces);
  const spans = plan.covers.flatMap((cover, index) => {
    const clip = clips.find((c) => c.ref === cover.asset);
    const from = wordFrame(transcript, pieces, cover.first, "start");
    const to = wordFrame(transcript, pieces, cover.last, "end");
    return clip && from !== null && to !== null ? [{ cover, index, clip, from, to }] : [];
  });
  return spans.map(({ cover, index, clip, from, to }, i) => {
    const next = spans[i + 1]?.from ?? total;
    const chained = i + 1 < spans.length && next - to < CHAIN_FRAMES;
    const until = chained ? next : to + 4;
    let frames = Math.min(Math.max(until - from, COVER_SECONDS * EDIT_FPS), next - from);
    let clipFrom = 0;
    if (clip.seconds !== null) {
      frames = Math.min(frames, Math.floor(clip.seconds * EDIT_FPS) - 1);
      clipFrom = Math.max(0, Math.min(cover.from, clip.seconds - (frames + 1) / EDIT_FPS));
    }
    return { index, asset: cover.asset, from, frames: Math.max(0, frames), clipFrom };
  });
}

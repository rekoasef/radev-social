// Changing an on-camera cut by hand, from its text (ADR 0037, C3), and the captions it gets. Like the
// AI, the operator only chooses words that were said, in the order they were said: what is kept is a
// set of word numbers, and the pieces come out of it. No I/O.
import type { EditFormat } from "@radev/core";
import { EDIT_FPS } from "../edits/framing";
import { captionsOf, type EditCaptions, type EditVoiceSpoken } from "../edits/voice";
import type { Transcript } from "../transcript";
import { type CutPiece, phraseOfWord, wordFrame } from "./cut";
import { type CameraPlanDoc, keptWord, strongWords } from "./plan";

type Piece = CameraPlanDoc["pieces"][number];

/** The longest a word can be written by hand. */
export const SPELLING_MAX = 40;

/** The first and last word of the phrase a word is in, or null. */
export function phraseRange(
  transcript: Transcript,
  id: number,
): { first: number; last: number } | null {
  const words = phraseOfWord(transcript, id)?.words;
  const first = words?.[0];
  const last = words?.at(-1);
  return first && last ? { first: first.id, last: last.id } : null;
}

/**
 * The pieces of a set of kept words: runs of words that follow each other inside a phrase, in the
 * order they were said. A piece keeps the AI's `why` of the piece it came from.
 */
export function piecesFromKept(
  transcript: Transcript,
  kept: ReadonlySet<number>,
  before: readonly Piece[],
): Piece[] {
  const pieces: Piece[] = [];
  for (const phrase of transcript.phrases) {
    let run: Piece | null = null;
    for (const word of phrase.words) {
      if (!kept.has(word.id)) {
        run = null;
        continue;
      }
      if (run) {
        run.last = word.id;
        continue;
      }
      const from = before.find((p) => word.id >= p.first && word.id <= p.last);
      run = { first: word.id, last: word.id, why: from?.why ?? "" };
      pieces.push(run);
    }
  }
  return pieces;
}

export type CameraHandResult =
  | { ok: true; plan: CameraPlanDoc; droppedCovers: number }
  | { ok: false; message: string };

/**
 * Takes out (`keep: false`) or brings back the words from `first` to `last`. A take whose words went
 * out goes with them (`droppedCovers` says how many), and so does a strong word.
 */
export function setWordsKept(
  plan: CameraPlanDoc,
  transcript: Transcript,
  range: { first: number; last: number },
  keep: boolean,
): CameraHandResult {
  const from = Math.min(range.first, range.last);
  const to = Math.max(range.first, range.last);
  const kept = new Set<number>();
  for (const phrase of transcript.phrases) {
    for (const { id } of phrase.words) {
      const touched = id >= from && id <= to;
      if (touched ? keep : keptWord(plan, id)) kept.add(id);
    }
  }
  if (kept.size === 0) return { ok: false, message: "El video no puede quedar sin palabras." };
  const pieces = piecesFromKept(transcript, kept, plan.pieces);
  const covers = plan.covers.filter((c) => kept.has(c.first) && kept.has(c.last));
  const next = { ...plan, pieces, covers };
  return {
    ok: true,
    plan: { ...next, strong: [...strongWords(next, transcript)] },
    droppedCovers: plan.covers.length - covers.length,
  };
}

/** How a word is written in the captions: corrected by hand or by the AI, or as it was heard. */
export function spelledWord(
  plan: Pick<CameraPlanDoc, "spelling">,
  transcript: Transcript,
  id: number,
): string {
  const fixed = plan.spelling.find((s) => s.id === id)?.word;
  return fixed ?? phraseOfWord(transcript, id)?.words.find((w) => w.id === id)?.word ?? "";
}

/**
 * Writes a word another way in the captions (the sound does not change). Empty, or as it was
 * heard, goes back to what was heard.
 */
export function spellWord(
  plan: CameraPlanDoc,
  transcript: Transcript,
  id: number,
  text: string,
): CameraPlanDoc {
  const heard = phraseOfWord(transcript, id)?.words.find((w) => w.id === id)?.word;
  if (heard === undefined) return plan;
  const word = text.trim().replace(/\s+/g, " ").slice(0, SPELLING_MAX);
  const spelling = plan.spelling.filter((s) => s.id !== id);
  if (word !== "" && word !== heard) spelling.push({ id, word });
  spelling.sort((a, b) => a.id - b.id);
  return { ...plan, spelling };
}

/** Marks a word that stayed as the strong one of its phrase, or unmarks it. */
export function toggleStrong(
  plan: CameraPlanDoc,
  transcript: Transcript,
  id: number,
): CameraPlanDoc {
  const current = strongWords(plan, transcript);
  if (current.has(id)) return { ...plan, strong: [...current].filter((s) => s !== id) };
  const phrase = phraseOfWord(transcript, id);
  if (!phrase || !keptWord(plan, id)) return plan;
  const others = [...current].filter((s) => !phrase.words.some((w) => w.id === s));
  return { ...plan, strong: [...others, id].sort((a, b) => a - b) };
}

/** A caption word on the video's timeline (`part`: the piece it is in). */
export type CameraCaptionWord = EditVoiceSpoken & { id: number; strong: boolean };

/** The words that stayed, as the captions show them, in seconds of the video. */
export function cameraCaptionWords(
  plan: Pick<CameraPlanDoc, "pieces" | "spelling" | "strong">,
  transcript: Transcript,
  pieces: readonly CutPiece[],
): CameraCaptionWord[] {
  const strong = strongWords(plan, transcript);
  const words: CameraCaptionWord[] = [];
  for (const [part, piece] of pieces.entries()) {
    for (const phrase of transcript.phrases) {
      for (const { id } of phrase.words) {
        if (id < piece.first || id > piece.last) continue;
        const start = wordFrame(transcript, pieces, id, "start");
        const end = wordFrame(transcript, pieces, id, "end");
        const word = spelledWord(plan, transcript, id);
        if (start === null || end === null || word === "") continue;
        words.push({
          id,
          word,
          start: start / EDIT_FPS,
          end: Math.max(end, start + 1) / EDIT_FPS,
          part,
          strong: strong.has(id),
        });
      }
    }
  }
  return words;
}

/** The captions of an on-camera video: on by default, because the voice is the recording's. */
export const cameraCaptionsOf = (
  plan: Pick<CameraPlanDoc, "captions">,
  format: EditFormat,
): EditCaptions => captionsOf(plan, format, "uploaded");

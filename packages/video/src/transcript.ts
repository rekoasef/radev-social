// What is said in a recording and when (ADR 0037, C1): Whisper's words placed on the stretches of
// sound that ffmpeg finds. It serves the on-camera videos, the client's own audio (E6) and the
// operator's voice (ADR 0033). No I/O: the worker runs ffmpeg and Whisper.
//
// What the first real recording taught (spikes/video-camera, 2026-12-14):
// - Whisper's plain word times are off by 0.6 s; aligned (DTW), a word's END is right to ~0.06 s.
// - It skips false starts and noises: a stretch with sound and no words stays, marked by having none.
// - It makes words up where nobody speaks, several at the same instant: those are dropped.
import { z } from "zod";
import type { HeardWord } from "./recording";

export type Span = { start: number; end: number };

const transcriptWordSchema = z.object({
  /** Its place in the whole transcript: the cut picks words by this number. */
  id: z.number().int().nonnegative(),
  word: z.string().min(1),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
});

/** A stretch of sound between two pauses. Without words: a noise or a false start. */
const phraseSchema = z.object({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  words: z.array(transcriptWordSchema),
});

export const transcriptSchema = z.object({
  seconds: z.number().positive(),
  phrases: z.array(phraseSchema),
  /** Several recordings, one after the other (ADR 0037, C10): where each one is. */
  parts: z
    .array(
      z.object({
        assetId: z.string().min(1),
        ref: z.string().min(1),
        from: z.number().int().nonnegative(),
        seconds: z.number().positive(),
      }),
    )
    .min(2)
    .optional(),
});
export type Transcript = z.infer<typeof transcriptSchema>;

/** Below this, a pause is part of speaking and does not split the phrase. */
const PAUSE_SECONDS = 0.45;
/** Shorter sounds are clicks. */
const MIN_SOUND_SECONDS = 0.12;
/** The shortest silence ffmpeg reports. */
export const MIN_SILENCE_SECONDS = 0.25;
/** How far from its stretch a word's end may fall (the aligned times are not exact). */
const EARLY_SECONDS = 0.1;
const LATE_SECONDS = 0.25;
/** Words closer than this are "at the same instant". */
const SAME_INSTANT_SECONDS = 0.03;
/**
 * Nobody says a word faster than this per letter: in the test recording the fastest took 0.027 and
 * the «gracias» that Whisper added after a phrase, 0.011.
 */
const MIN_LETTER_SECONDS = 0.02;

/**
 * The level (dB) under which there is silence, from what ffmpeg's `volumedetect` prints: relative to
 * the recording's own loudness, so a quiet room and a street both work.
 */
export function silenceThreshold(volumedetect: string): number {
  const mean = Number(/mean_volume: (-?[\d.]+)/.exec(volumedetect)?.[1] ?? -20);
  return Math.max(-50, mean - 14);
}

/** The silences that ffmpeg's `silencedetect` prints. One still open at the end lasts until the end. */
export function parseSilences(silencedetect: string, seconds: number): Span[] {
  const silences: Span[] = [];
  let start: number | null = null;
  for (const match of silencedetect.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const at = Math.min(seconds, Math.max(0, Number(match[2])));
    if (match[1] === "start") start = at;
    else if (start !== null) {
      silences.push({ start, end: at });
      start = null;
    }
  }
  if (start !== null) silences.push({ start, end: seconds });
  return silences;
}

/** What is left between the silences, joining what only a short pause separates. */
export function soundStretches(silences: readonly Span[], seconds: number): Span[] {
  const stretches: Span[] = [];
  let from = 0;
  for (const silence of [...silences, { start: seconds, end: seconds }]) {
    if (silence.start - from >= MIN_SOUND_SECONDS) {
      const last = stretches.at(-1);
      if (last && from - last.end < PAUSE_SECONDS) last.end = silence.start;
      else stretches.push({ start: from, end: silence.start });
    }
    from = silence.end;
  }
  return stretches;
}

/** The part we read of whisper-cli's full JSON (`-ojf`) with aligned times (`-dtw`). */
const whisperOutputSchema = z.object({
  transcription: z.array(
    z.object({
      tokens: z.array(z.object({ text: z.string(), t_dtw: z.number() })),
    }),
  ),
});

type WordEnd = { word: string; end: number };

/**
 * Whisper's tokens as words, each with the moment it ends: that of its last token with letters (the
 * "?" falls in the pause after). Throws if the output is not what `whisper-cli -ojf -dtw` writes.
 */
export function whisperWords(output: unknown): WordEnd[] {
  const words: WordEnd[] = [];
  let aligned = false;
  for (const segment of whisperOutputSchema.parse(output).transcription) {
    for (const token of segment.tokens) {
      const text = token.text.trim();
      if (!text || token.text.startsWith("[_")) continue;
      if (token.t_dtw >= 0) aligned = true;
      const last = words.at(-1);
      const end = token.t_dtw >= 0 ? token.t_dtw / 100 : (last?.end ?? 0);
      if (token.text.startsWith(" ") || !last) words.push({ word: text, end });
      else {
        last.word += text;
        if (/[\p{L}\p{N}]/u.test(text)) last.end = end;
      }
    }
  }
  // Without alignment every time would be 0 and everything would be dropped as made up.
  if (words.length > 0 && !aligned) throw new Error("Whisper no devolvió los tiempos alineados.");
  return words;
}

/**
 * Places the words on the stretches of sound. Dropped: those with no sound, one squeezed in after the
 * last real word of a phrase («gracias»), and those made up (three or more at the same instant). The last of these is kept: it is the real word the others were stuck
 * to, and if nobody spoke there it has no sound and goes out anyway.
 */
export function buildTranscript(
  heard: readonly WordEnd[],
  stretches: readonly Span[],
  seconds: number,
): { transcript: Transcript; dropped: WordEnd[] } {
  const same = (i: number) => {
    const [a, b] = [heard[i], heard[i + 1]];
    return !!a && !!b && Math.abs(a.end - b.end) < SAME_INSTANT_SECONDS;
  };
  const madeUp = (i: number) => same(i) && (same(i + 1) || same(i - 1));

  const dropped: WordEnd[] = [];
  const placed = stretches.map((span) => ({ span, words: [] as WordEnd[] }));
  for (const [i, word] of heard.entries()) {
    const home = placed.find(
      ({ span }) => word.end >= span.start - EARLY_SECONDS && word.end <= span.end + LATE_SECONDS,
    );
    if (!home || madeUp(i)) dropped.push(word);
    else home.words.push(word);
  }
  for (const { span, words } of placed) {
    for (let last = words.length - 1; last > 0; last--) {
      const [before, word] = [words[last - 1], words[last]];
      if (!before || !word) break;
      const letters = word.word.replace(/[^\p{L}\p{N}]/gu, "").length;
      if (Math.min(span.end, word.end) - before.end >= letters * MIN_LETTER_SECONDS) break;
      dropped.push(word);
      words.pop();
    }
  }

  let id = 0;
  const phrases = placed.map(({ span, words }) => {
    // Each word starts where the one before ends: Whisper only aligns the ends.
    let from = span.start;
    return {
      ...span,
      words: words.map(({ word, end }) => {
        const start = from;
        from = Math.min(span.end, Math.max(start, end, span.start + 0.05));
        return { id: id++, word, start, end: from };
      }),
    };
  });
  return { transcript: transcriptSchema.parse({ seconds, phrases }), dropped };
}

/** All the words in order, for what does not cut by phrases (captions, the operator's reading). */
export function transcriptWords(transcript: Transcript): HeardWord[] {
  return transcript.phrases.flatMap((phrase) =>
    phrase.words.map(({ word, start, end }) => ({ word, start, end })),
  );
}

/** The transcript an on-camera edit keeps (`edit_documents`, kind `transcript`). */
export const editTranscriptDocSchema = transcriptSchema.extend({
  /** The recording it comes from, the first if there are several (`edit_assets.id` and its short name). */
  assetId: z.string().min(1),
  ref: z.string().min(1),
});
export type EditTranscriptDoc = z.infer<typeof editTranscriptDocSchema>;

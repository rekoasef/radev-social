// What is said in a recording and when (ADR 0037, C1): Whisper's words placed on the stretches of
// sound between its pauses. It serves the on-camera videos, the client's own audio (E6) and the
// operator's voice (ADR 0033). No I/O: the worker reads the audio and runs Whisper.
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
/** The shortest silence that counts. */
const MIN_SILENCE_SECONDS = 0.25;
/** Enough before a word to know where it starts: longer than the closing of a «p» or a «t». */
export const WORD_PAUSE_SECONDS = 0.18;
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
/** Nor slower than this: what is over is a pause, left before the word. */
const longestWord = (word: string) => 0.5 + 0.13 * lettersOf(word);

const lettersOf = (word: string) => word.replace(/[^\p{L}\p{N}]/gu, "").length;

/** The windows the recording's loudness is measured in. */
export const LEVEL_SECONDS = 0.03;
/** Digital silence counts as this (dB): a recording with its noise removed has no floor of its own. */
const QUIETEST = -70;
/** With less than this (dB) between the noise and the voice (loud music under it), nothing is a pause. */
const LEAST_RANGE = 9;
/** How far up from the noise to the voice the limit is, and how much above the noise at least (dB). */
const ABOVE_NOISE = { part: 0.3, least: 4 } as const;

/** How loud each window of a recording is, in dB (RMS), from its 16-bit samples. */
export function soundLevels(samples: Int16Array, rate: number): number[] {
  const size = Math.max(1, Math.round(LEVEL_SECONDS * rate));
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += size) {
    const end = Math.min(samples.length, at + size);
    let sum = 0;
    for (let i = at; i < end; i++) sum += (samples[i] ?? 0) ** 2;
    const level = 20 * Math.log10(Math.sqrt(sum / (end - at)) / 32_768);
    levels.push(Math.max(QUIETEST, level));
  }
  return levels;
}

/**
 * The level (dB) under which there is silence, or null if the recording has no pauses to tell apart.
 * It goes up from the room's own noise and not down from the voice: with a noisy room the limit was
 * under the noise and no pause was found (2026-12-28, ADR 0053). Measured by windows because the
 * noise's loose peaks go over any limit that sits below the voice.
 */
export function silenceThreshold(levels: readonly number[]): number | null {
  const sorted = [...levels].sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.floor((sorted.length - 1) * part)] ?? QUIETEST;
  const [noise, voice] = [at(0.05), at(0.9)];
  if (voice - noise < LEAST_RANGE) return null;
  return noise + Math.max(ABOVE_NOISE.least, (voice - noise) * ABOVE_NOISE.part);
}

/** The pauses of a recording, from how loud each of its windows is. */
export function findSilences(
  levels: readonly number[],
  seconds: number,
  least: number = MIN_SILENCE_SECONDS,
): Span[] {
  const limit = silenceThreshold(levels);
  if (limit === null) return [];
  const silences: Span[] = [];
  let from: number | null = null;
  for (let i = 0; i <= levels.length; i++) {
    const quiet = i < levels.length && (levels[i] ?? 0) < limit;
    if (quiet) from ??= i;
    else if (from !== null) {
      const span = { start: from * LEVEL_SECONDS, end: Math.min(seconds, i * LEVEL_SECONDS) };
      if (span.end - span.start >= least) silences.push(span);
      from = null;
    }
  }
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

/** The most between two pieces of the same word (seconds). */
const MOST_INSIDE_WORD = 0.6;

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
        // A piece of a word far after the rest fell in the pause that follows («mí» + «o», 1 s later).
        if (/[\p{L}\p{N}]/u.test(text) && end - last.end < MOST_INSIDE_WORD) last.end = end;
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
  silences: readonly Span[] = [],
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
      const letters = lettersOf(word.word);
      if (Math.min(span.end, word.end) - before.end >= letters * MIN_LETTER_SECONDS) break;
      dropped.push(word);
      words.pop();
    }
  }

  let id = 0;
  const phrases = placed.map(({ span, words }) => {
    // Each word starts where the one before ends (Whisper only aligns the ends), unless it would last
    // longer than anyone takes to say it.
    let from = span.start;
    return {
      ...span,
      words: words.map(({ word, end }) => {
        const before = from;
        from = Math.min(span.end, Math.max(before, end, span.start + 0.05));
        const start = Math.max(before, from - longestWord(word));
        return { id: id++, word, start, end: from };
      }),
    };
  });
  const transcript = transcriptSchema.parse({ seconds, phrases });
  return { transcript: startAfterPauses(transcript, silences), dropped };
}

/** How long the word before can go on past the end Whisper gave it (seconds). */
const TAIL_SECONDS = 0.25;

/**
 * A word starts where the one before ends, so a pause too short to split the phrase counted as part
 * of the word after it, and what goes on that word came in up to half a second early (2026-12-30:
 * «Lumus», «luminosidad»). With the pauses, it starts when it is heard. The ends do not move.
 */
export function startAfterPauses<T extends Transcript>(
  transcript: T,
  silences: readonly Span[],
): T {
  return {
    ...transcript,
    phrases: transcript.phrases.map((phrase) => ({
      ...phrase,
      words: phrase.words.map((word) => {
        const pause = silences.findLast(
          (s) =>
            s.end > word.start &&
            s.start <= word.start + TAIL_SECONDS &&
            word.end - s.end >= Math.max(0.05, lettersOf(word.word) * MIN_LETTER_SECONDS),
        );
        return pause ? { ...word, start: pause.end } : word;
      }),
    })),
  };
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

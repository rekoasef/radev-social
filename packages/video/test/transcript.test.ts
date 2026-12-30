import { describe, expect, it } from "vitest";
import {
  buildTranscript,
  findSilences,
  LEVEL_SECONDS,
  silenceThreshold,
  soundLevels,
  soundStretches,
  startAfterPauses,
  transcriptWords,
  whisperWords,
} from "../src";

/** whisper-cli's JSON (`-ojf -dtw`): [text, aligned time in hundredths]. */
const output = (...tokens: [string, number][]) => ({
  transcription: [
    {
      text: "",
      tokens: [["[_BEG_]", -1] as const, ...tokens].map(([text, t_dtw]) => ({ text, t_dtw })),
    },
  ],
});
const at = (word: string, end: number) => ({ word, end });

describe("silences", () => {
  /** Windows at a level, for some seconds; the noise goes up and down a bit, as a room's does. */
  const during = (seconds: number, level: number) =>
    Array.from({ length: Math.round(seconds / LEVEL_SECONDS) }, (_, i) => level + (i % 3) - 1);

  it("measures how loud each window is", () => {
    const loud = Int16Array.from({ length: 480 }, () => 16_384);
    const levels = soundLevels(Int16Array.from([...loud, ...new Array(480).fill(0)]), 16_000);
    expect(levels[0]).toBeCloseTo(-6, 0);
    expect(levels[1]).toBe(-70);
  });

  it("finds the pauses of a noisy room, a quiet one and one with its noise removed (ADR 0053)", () => {
    for (const noise of [-44, -60, -90]) {
      const levels = [...during(3, -25), ...during(1.2, noise), ...during(3, -25)];
      const [silence, ...others] = findSilences(levels, 7.2);
      expect(others).toEqual([]);
      expect(silence?.start).toBeCloseTo(3, 1);
      expect(silence?.end).toBeCloseTo(4.2, 1);
    }
  });

  it("leaves out the breaths, and lasts until the end if nobody speaks again", () => {
    const levels = [...during(2, -25), ...during(0.15, -45), ...during(2, -25), ...during(2, -45)];
    const silences = findSilences(levels, 6.15);
    expect(silences).toHaveLength(1);
    expect(silences[0]?.end).toBeCloseTo(6.15, 1);
  });

  it("finds none when the sound never goes down", () => {
    expect(silenceThreshold(during(5, -20))).toBeNull();
    expect(findSilences(during(5, -20), 5)).toEqual([]);
  });
});

describe("soundStretches", () => {
  it("joins what a short pause separates and drops clicks", () => {
    const silences = [
      { start: 0, end: 1 },
      { start: 2, end: 2.3 }, // a breath: the same phrase
      { start: 4, end: 5 },
      { start: 5.05, end: 6 }, // a click of 0.05 s before it
    ];
    expect(soundStretches(silences, 8)).toEqual([
      { start: 1, end: 4 },
      { start: 6, end: 8 },
    ]);
  });

  it("is the whole recording when there is no silence, and nothing when all is silence", () => {
    expect(soundStretches([], 5)).toEqual([{ start: 0, end: 5 }]);
    expect(soundStretches([{ start: 0, end: 5 }], 5)).toEqual([]);
  });
});

describe("whisperWords", () => {
  it("joins the tokens of a word, which ends at its last letters", () => {
    const words = whisperWords(
      output([" ¿", 90], ["có", 100], ["mo", 120], ["?", 300], [" se", 320]),
    );
    expect(words).toEqual([at("¿cómo?", 1.2), at("se", 3.2)]);
  });

  it("does not let the end of a word fall in the pause after it", () => {
    const words = whisperWords(output([" atrás", 1838], [" mí", 1862], ["o", 1962]));
    expect(words).toEqual([at("atrás", 18.38), at("mío", 18.62)]);
  });

  it("refuses an output without aligned times or of another shape", () => {
    expect(() => whisperWords(output([" hola", -1]))).toThrow("alineados");
    expect(() => whisperWords({ text: "hola" })).toThrow();
    expect(whisperWords({ transcription: [] })).toEqual([]);
  });
});

describe("buildTranscript", () => {
  const stretches = [
    { start: 1, end: 3 },
    { start: 5, end: 5.5 },
    { start: 7, end: 9 },
  ];

  it("puts each word on its stretch, starting where the one before ends", () => {
    const heard = [at("la", 2.1), at("tela", 3.1), at("se", 7.6), at("estira", 8.8)];
    const { transcript, dropped } = buildTranscript(heard, stretches, 10);
    expect(dropped).toEqual([]);
    expect(transcript.phrases.map((p) => p.words.map((w) => w.word))).toEqual([
      ["la", "tela"],
      [], // sound without words: a false start
      ["se", "estira"],
    ]);
    expect(transcriptWords(transcript)).toEqual([
      { word: "la", start: expect.closeTo(1.34, 5), end: 2.1 },
      { word: "tela", start: 2.1, end: 3 },
      { word: "se", start: 7, end: 7.6 },
      { word: "estira", start: 7.6, end: 8.8 },
    ]);
    expect(transcript.phrases.flatMap((p) => p.words.map((w) => w.id))).toEqual([0, 1, 2, 3]);
  });

  it("leaves a pause before a word out of it, instead of stretching it (ADR 0053)", () => {
    const heard = [at("bien", 0.5), at("para", 6.4)];
    const { transcript } = buildTranscript(heard, [{ start: 0, end: 7 }], 7);
    const [bien, para] = transcriptWords(transcript);
    expect(bien?.end).toBe(0.5);
    expect(para?.end).toBe(6.4);
    expect(para?.start).toBeGreaterThan(5);
  });

  it("drops the words heard where nobody speaks", () => {
    const { transcript, dropped } = buildTranscript([at("gracias", 4.2)], stretches, 10);
    expect(dropped.map((w) => w.word)).toEqual(["gracias"]);
    expect(transcriptWords(transcript)).toEqual([]);
  });

  it("drops three or more words at the same instant, but the last", () => {
    const heard = [at("por", 7.2), at("ver", 7.21), at("el", 7.2), at("segundo", 7.21)];
    const { transcript, dropped } = buildTranscript(heard, stretches, 10);
    expect(dropped.map((w) => w.word)).toEqual(["por", "ver", "el"]);
    expect(transcriptWords(transcript).map((w) => w.word)).toEqual(["segundo"]);
  });

  it("drops a word squeezed in after the last one of a phrase, not a quick real one", () => {
    const invented = [at("mis", 8.5), at("manos", 8.9), at("gracias", 8.98)];
    const { transcript, dropped } = buildTranscript(invented, stretches, 10);
    expect(dropped.map((w) => w.word)).toEqual(["gracias"]);
    expect(transcriptWords(transcript).map((w) => w.word)).toEqual(["mis", "manos"]);

    const real = [at("qué", 8.5), at("es", 8.6), at("esto", 8.8)];
    expect(buildTranscript(real, stretches, 10).dropped).toEqual([]);
    // Alone in its stretch there is nothing to measure it against: it stays.
    expect(buildTranscript([at("hola", 7.02)], stretches, 10).dropped).toEqual([]);
  });

  it("keeps two short words at the same instant, never with times going back", () => {
    const heard = [at("a", 7.5), at("el", 7.5), at("logo", 7.45), at("va", 7.8)];
    const words = transcriptWords(buildTranscript(heard, stretches, 10).transcript);
    const times = words.flatMap((w) => [w.start, w.end]);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("startAfterPauses", () => {
  const said = (start: number, end: number, word: string) => ({ id: 0, word, start, end });
  const phrase = (...words: ReturnType<typeof said>[]) => ({
    seconds: 30,
    phrases: [{ start: 15, end: 20, words }],
  });
  const starts = (t: ReturnType<typeof phrase>) => t.phrases[0]?.words.map((w) => w.start);

  it("starts a word when it is heard, not in the short pause before it (2026-12-30)", () => {
    const t = phrase(said(15.84, 16.36, "diga"), said(16.36, 17.31, "Lumus"));
    const fixed = startAfterPauses(t, [{ start: 16.5, end: 16.8 }]);
    expect(starts(fixed)).toEqual([15.84, 16.8]);
    expect(fixed.phrases[0]?.words[1]?.end).toBe(17.31);
  });

  it("leaves a word with a pause inside, or with no sound after it, as it was", () => {
    const t = phrase(said(16, 17.5, "transiciones"));
    expect(starts(startAfterPauses(t, [{ start: 16.7, end: 17 }]))).toEqual([16]);
    expect(starts(startAfterPauses(t, [{ start: 16.1, end: 17.48 }]))).toEqual([16]);
  });
});

import { describe, expect, it } from "vitest";
import {
  buildTranscript,
  parseSilences,
  silenceThreshold,
  soundStretches,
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
  it("measures silence against the recording's own loudness, with a floor", () => {
    expect(silenceThreshold("[x] mean_volume: -21.9 dB\n[x] max_volume: -3 dB")).toBeCloseTo(-35.9);
    expect(silenceThreshold("mean_volume: -60.0 dB")).toBe(-50);
  });

  it("reads them from ffmpeg, also one that starts before 0 or never ends", () => {
    const log = [
      "[silencedetect] silence_start: -0.01",
      "[silencedetect] silence_end: 1.5 | silence_duration: 1.51",
      "[silencedetect] silence_start: 8.2",
    ].join("\n");
    expect(parseSilences(log, 10)).toEqual([
      { start: 0, end: 1.5 },
      { start: 8.2, end: 10 },
    ]);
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
    const heard = [at("la", 1.4), at("tela", 3.1), at("se", 7.3), at("estira", 8.8)];
    const { transcript, dropped } = buildTranscript(heard, stretches, 10);
    expect(dropped).toEqual([]);
    expect(transcript.phrases.map((p) => p.words.map((w) => w.word))).toEqual([
      ["la", "tela"],
      [], // sound without words: a false start
      ["se", "estira"],
    ]);
    expect(transcriptWords(transcript)).toEqual([
      { word: "la", start: 1, end: 1.4 },
      { word: "tela", start: 1.4, end: 3 },
      { word: "se", start: 7, end: 7.3 },
      { word: "estira", start: 7.3, end: 8.8 },
    ]);
    expect(transcript.phrases.flatMap((p) => p.words.map((w) => w.id))).toEqual([0, 1, 2, 3]);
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

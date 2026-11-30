import { describe, expect, it } from "vitest";
import { alignRecording, type HeardWord, recordingProblem } from "../src";

const texts = ["El Vasa zarpó en 1628.", "A poco de salir, se hundió.", "¿Por qué pasó?"];
/** One word per half second, as Whisper would hear a clean reading. */
const hear = (text: string, from = 0.5): HeardWord[] =>
  text.split(" ").map((word, i) => ({ word, start: from + i * 0.5, end: from + i * 0.5 + 0.4 }));

describe("alignRecording", () => {
  it("gives each word of the script the time it is said", () => {
    const heard = hear("el vasa zarpó en 1628 a poco de salir se hundió por qué pasó");
    const result = alignRecording(texts, heard);
    expect(result.match).toBe(1);
    expect(result.words.map((w) => w.word)).toEqual(texts.join(" ").split(" "));
    expect(result.words[0]).toMatchObject({ start: 0.5, end: 0.9 });
    expect(recordingProblem(result)).toBeNull();
  });

  it("spreads the words it did not recognize between their neighbors", () => {
    // the year read in words, and a stumble
    const heard = hear(
      "el vasa zarpó en mil seiscientos veintiocho a eh poco de salir se hundió por qué pasó",
    );
    const result = alignRecording(texts, heard);
    expect(result.match).toBeGreaterThan(0.9);
    const times = result.words.flatMap((w) => [w.start, w.end]);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(recordingProblem(result)).toBeNull();
  });

  it("says when a scene was skipped", () => {
    const result = alignRecording(texts, hear("el vasa zarpó en 1628 a poco de salir se hundió"));
    expect(result.silentScenes).toEqual([3]);
    expect(recordingProblem(result)).toContain("escenas 3");
  });

  it("refuses an audio that is something else", () => {
    const result = alignRecording(texts, hear("hola esto es una prueba del micrófono"));
    expect(recordingProblem(result)).toContain("Solo reconocí");
  });
});

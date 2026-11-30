import { describe, expect, it } from "vitest";
import {
  checkRecordingFile,
  combineRecordings,
  type RecordingPart,
  recordingState,
} from "./video-recording";

const texts = ["El Vasa zarpó ese día.", "¿Por qué se hundió?"];
const upload = { file: "own/take-1.m4a" };
const heard = texts
  .join(" ")
  .split(" ")
  .map((word, i) => ({ word, start: i, end: i + 0.5 }));

describe("recordingState", () => {
  it("is none without an upload, and listening until the worker answers for that file", () => {
    expect(recordingState(undefined, undefined, texts)).toEqual({ state: "none" });
    expect(recordingState(upload, undefined, texts)).toEqual({ state: "listening" });
    expect(recordingState(upload, { file: "own/take-0.m4a", heard }, texts)).toEqual({
      state: "listening",
    });
  });

  it("is ready when the audio reads this script, and says why when it does not", () => {
    const result = { file: upload.file, heard };
    expect(recordingState(upload, result, texts)).toMatchObject({ state: "ready", match: 1 });
    expect(recordingState(upload, result, ["Otra historia totalmente distinta."])).toMatchObject({
      state: "problem",
    });
    expect(
      recordingState(upload, { file: upload.file, heard: [], error: "No pude leerlo." }, texts),
    ).toEqual({ state: "problem", message: "No pude leerlo." });
  });
});

describe("checkRecordingFile", () => {
  it("takes the audio of a phone and refuses other files", () => {
    expect(checkRecordingFile("Nueva grabación.M4A", 1000)).toEqual({
      ok: true,
      extension: "m4a",
    });
    expect(checkRecordingFile("foto.jpg", 1000).ok).toBe(false);
    expect(checkRecordingFile("a.wav", 0).ok).toBe(false);
    expect(checkRecordingFile("a.wav", 41 * 1024 * 1024).ok).toBe(false);
  });
});

describe("combineRecordings (ADR 0034: one per chapter, all or none)", () => {
  const part = (n: number, recording: RecordingPart["recording"]): RecordingPart => ({
    part: n,
    label: `Capítulo ${n}: algo`,
    script: "",
    recording,
  });
  const ready = { state: "ready", match: 0.9 } as const;

  it("is none without recordings, and ready with all of them (the worst match)", () => {
    expect(combineRecordings([part(1, { state: "none" }), part(2, { state: "none" })])).toEqual({
      state: "none",
    });
    expect(combineRecordings([part(1, ready), part(2, { state: "ready", match: 0.7 })])).toEqual({
      state: "ready",
      match: 0.7,
    });
  });

  it("says which chapters are missing, and which one has a problem", () => {
    expect(combineRecordings([part(1, ready), part(2, { state: "none" })])).toMatchObject({
      state: "problem",
      message: expect.stringContaining("capítulo 2"),
    });
    expect(
      combineRecordings([part(1, ready), part(2, { state: "problem", message: "No se oye." })]),
    ).toEqual({ state: "problem", message: "Capítulo 2: No se oye." });
    expect(combineRecordings([part(1, ready), part(2, { state: "listening" })])).toEqual({
      state: "listening",
    });
  });
});

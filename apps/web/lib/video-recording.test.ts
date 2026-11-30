import { describe, expect, it } from "vitest";
import { checkRecordingFile, recordingState } from "./video-recording";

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

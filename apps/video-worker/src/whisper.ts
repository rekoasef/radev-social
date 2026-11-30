import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HeardWord } from "@radev/video";
import { transcribe } from "@remotion/install-whisper-cpp";

// Whisper (whisper.cpp) listens to the operator's recording and says when each word is said
// (ADR 0033). It runs on the CPU, inside the video-worker image: the audio never leaves the machine.

/** The version and model built into the image (Dockerfile). */
const WHISPER_VERSION = "1.7.6";
const WHISPER_MODEL = "small";

/** Whisper only reads 16 kHz mono WAV. */
function toWav16k(input: string, output: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      input,
      "-ar",
      "16000",
      "-ac",
      "1",
      output,
    ]);
    ffmpeg.on("error", (e) => reject(new Error(`No se pudo correr ffmpeg: ${e.message}`)));
    ffmpeg.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error("No pude leer ese archivo de audio.")),
    );
  });
}

export async function listen(audioPath: string): Promise<HeardWord[]> {
  const whisperPath = process.env.WHISPER_DIR;
  const modelFolder = process.env.WHISPER_MODEL_DIR;
  if (!whisperPath || !modelFolder) {
    throw new Error(
      "Whisper no está instalado en esta máquina: corré el video-worker con Docker (--profile video).",
    );
  }
  const dir = await mkdtemp(join(tmpdir(), "whisper-"));
  try {
    const wav = join(dir, "audio.wav");
    await toWav16k(audioPath, wav);
    const { transcription } = await transcribe({
      inputPath: wav,
      whisperPath,
      whisperCppVersion: WHISPER_VERSION,
      model: WHISPER_MODEL,
      modelFolder,
      language: "es",
      tokenLevelTimestamps: false,
      tokensPerItem: 1,
      splitOnWord: true,
      printOutput: false,
    });
    return transcription.flatMap((item) => {
      const word = item.text.trim();
      return word ? [{ word, start: item.offsets.from / 1000, end: item.offsets.to / 1000 }] : [];
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

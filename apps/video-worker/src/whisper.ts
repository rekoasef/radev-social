import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildTranscript,
  type HeardWord,
  MIN_SILENCE_SECONDS,
  parseSilences,
  silenceThreshold,
  soundStretches,
  type Transcript,
  transcriptWords,
  whisperWords,
} from "@radev/video";

// Whisper (whisper.cpp) listens to a recording and says when each word is said (ADR 0033 and 0037).
// It runs on the CPU, inside the video-worker image: the audio never leaves the machine. The plain
// times it gives are off by up to 1.6 s, so it runs with alignment (`-dtw`).

/** The model built into the image (Dockerfile), and the name of its alignment in whisper.cpp. */
const WHISPER_MODEL_FILE = "ggml-large-v3-turbo-q5_0.bin";
const WHISPER_ALIGNMENT = "large.v3.turbo";
/** Whisper only reads 16 kHz mono WAV (16 bits: two bytes per sample). */
const WAV_RATE = 16_000;

/** Runs a program and gives back what it prints on stderr (where ffmpeg reports). */
function run(command: string, args: string[], problem: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (e) => reject(new Error(`${problem} (${command}: ${e.message})`)));
    child.on("close", (code) =>
      code === 0 ? resolve(stderr) : reject(new Error(problem, { cause: stderr.slice(-800) })),
    );
  });
}

/** What is said in a video or audio file, by phrases and with the time of each word. */
export async function transcribe(path: string): Promise<Transcript> {
  const whisperDir = process.env.WHISPER_DIR;
  const modelDir = process.env.WHISPER_MODEL_DIR;
  if (!whisperDir || !modelDir) {
    throw new Error(
      "Whisper no está instalado en esta máquina: corré el video-worker con Docker (--profile video).",
    );
  }
  const dir = await mkdtemp(join(tmpdir(), "whisper-"));
  try {
    const wav = join(dir, "audio.wav");
    const unreadable = "No pude leer ese archivo de audio.";
    const toWav = ["-v", "error", "-y", "-i", path, "-vn", "-ar", String(WAV_RATE), "-ac", "1"];
    await run("ffmpeg", [...toWav, "-c:a", "pcm_s16le", wav], unreadable);
    const seconds = (await stat(wav)).size / (WAV_RATE * 2);

    const measure = (filter: string) =>
      run("ffmpeg", ["-nostats", "-i", wav, "-af", filter, "-f", "null", "-"], unreadable);
    const threshold = silenceThreshold(await measure("volumedetect"));
    const silences = parseSilences(
      await measure(`silencedetect=noise=${threshold}dB:d=${MIN_SILENCE_SECONDS}`),
      seconds,
    );

    const heard = join(dir, "heard");
    await run(
      join(whisperDir, "build/bin/whisper-cli"),
      [
        ...["-m", join(modelDir, WHISPER_MODEL_FILE), "-dtw", WHISPER_ALIGNMENT, "-l", "es"],
        ...["-t", String(Math.min(4, availableParallelism()))],
        ...["-ojf", "-of", heard, "-f", wav],
      ],
      "Whisper no pudo escuchar el audio.",
    );
    const words = whisperWords(JSON.parse(await readFile(`${heard}.json`, "utf8")));
    return buildTranscript(words, soundStretches(silences, seconds), seconds).transcript;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Only the words, for what does not cut by phrases: captions and the operator's reading. */
export async function listen(path: string): Promise<HeardWord[]> {
  return transcriptWords(await transcribe(path));
}

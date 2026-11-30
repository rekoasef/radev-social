import {
  DEFAULT_TTS_MODEL,
  SAMPLE_RATE,
  splitScenes,
  type TtsError,
  type TtsProvider,
  VIDEO_FPS,
  wavFromPcm,
} from "@radev/ai";
import { canReuseVoice, type VoiceInput, voiceFingerprint } from "@radev/core";
import {
  alignRecording,
  RECORDING_RESULT_PATH,
  RECORDING_UPLOAD_PATH,
  recordingProblem,
  recordingResultSchema,
  recordingUploadSchema,
  scriptSchema,
  type VoiceDoc,
  voiceDocSchema,
} from "@radev/video";
import { type Office, type OfficeContext, OfficeFailure, type OfficeResult } from "../office";
import { readDocument, readJson } from "./util";

// Oficina 6, Locución: toda la narración en UN pedido a ElevenLabs (la entonación no se corta entre
// escenas), cortada por escena con los tiempos de las palabras. La voz se paga: si el texto, la voz,
// el modelo y la velocidad no cambiaron desde la última vez, se reutiliza el audio que ya está
// (salvo que el operador haya devuelto el video a Locución).

export type VoiceDeps = {
  /** Null without ELEVENLABS_API_KEY: the office then fails saying so. */
  tts: TtsProvider | null;
  /** The take (MP3) as mono 16-bit PCM at 48 kHz (ffmpeg). */
  decode(audio: Uint8Array): Promise<Int16Array>;
  /** The same from a file on disk: phone recordings cannot be read from a pipe. */
  decodeFile(path: string): Promise<Int16Array>;
};

const sceneName = (i: number) => `s${String(i).padStart(2, "0")}`;

/** What a TTS failure means for the video: the limit waits, no credits needs the operator. */
function failedTts(error: TtsError): OfficeResult {
  switch (error.kind) {
    case "rate_limited":
      return { kind: "rate_limited", retryAfterMs: error.retryAfterMs };
    case "no_credits":
      return { kind: "pause", reason: "budget", message: error.message };
    case "alignment":
      throw new OfficeFailure(`La voz: ${error.message}`, true);
    case "validation":
      throw new OfficeFailure(`La voz: ${error.message}`, true);
    case "provider_error":
      throw new OfficeFailure(`La voz: ${error.message}`, error.retryable);
  }
}

export const createVoiceOffice =
  (deps: VoiceDeps): Office =>
  async (ctx) => {
    const script = await readDocument(ctx, "script", scriptSchema);
    // The operator's own recording, if he uploaded one (ADR 0033): nothing is paid.
    const own = recordingUploadSchema.safeParse(await readJson(ctx, RECORDING_UPLOAD_PATH));
    if (own.success) {
      const texts = script.scenes.map((s) => s.narration);
      return ownVoice(ctx, deps, own.data.file, texts);
    }
    const voice = await ctx.voice();
    if (!voice) {
      throw new OfficeFailure("El video no tiene voz: elegí una en el catálogo de voces.", false);
    }
    const texts = script.scenes.map((s) => s.narration);
    const input: VoiceInput = {
      texts,
      voiceId: voice.externalId,
      model: DEFAULT_TTS_MODEL,
      speed: voice.speed,
    };

    // The same narration and voice as the last time: the audio is already paid for. Except when the
    // operator sent the finished video back to the voice: he wants another take. At this stage a
    // rejection note only means that (approving the script clears the note).
    const saved = voiceDocSchema.safeParse(await ctx.document("voice"));
    const retake = ctx.video.rejectionNote !== null;
    if (!retake && saved.success && canReuseVoice(saved.data.fingerprint, input)) {
      const first = saved.data.scenes[0];
      if (first && (await ctx.files.read(first.audio))) {
        ctx.log.info("voice reused: nothing changed since the last take");
        return { kind: "done", documents: [{ kind: "voice", data: saved.data, origin: "office" }] };
      }
    }

    if (!deps.tts) {
      throw new OfficeFailure("Falta ELEVENLABS_API_KEY en el .env de esta máquina.", false);
    }
    const made = await deps.tts.synthesize({
      texts,
      voiceId: input.voiceId,
      model: input.model,
      speed: input.speed,
    });
    if (!made.ok) return failedTts(made.error);

    const pcm = await deps.decode(made.audio);
    const scenes = splitScenes(pcm, made.words, texts);
    await ctx.files.write("voice/full.mp3", made.audio);
    const doc = await writeScenes(ctx, scenes, texts, {
      fingerprint: voiceFingerprint(input),
      voiceId: input.voiceId,
      model: made.model,
      speed: input.speed,
      characters: made.characters,
      full: "voice/full.mp3",
    });
    ctx.log.info("voice made", {
      characters: made.characters,
      seconds: Math.round(doc.totalFrames / VIDEO_FPS),
    });
    // What is left this month, as of this take (the web has no key to ask).
    const quota = (await deps.tts.quota?.()) ?? null;
    return {
      kind: "done",
      documents: [{ kind: "voice", data: doc, origin: "office" }],
      usage: [
        {
          kind: "tts",
          quantity: made.characters,
          unit: "characters",
          durationMs: made.durationMs,
          ...(quota ? { data: { quota } } : {}),
        },
      ],
    };
  };

/** Writes the audio and words of every scene and returns the document. */
async function writeScenes(
  ctx: OfficeContext,
  scenes: ReturnType<typeof splitScenes>,
  texts: readonly string[],
  head: Pick<VoiceDoc, "fingerprint" | "voiceId" | "model" | "speed" | "characters" | "full">,
): Promise<VoiceDoc> {
  const doc: VoiceDoc = {
    ...head,
    fps: VIDEO_FPS,
    totalFrames: scenes.reduce((n, s) => n + s.frames, 0),
    scenes: [],
  };
  for (const scene of scenes) {
    const name = sceneName(scene.index);
    await ctx.files.write(`voice/${name}.wav`, wavFromPcm(scene.pcm, SAMPLE_RATE));
    await ctx.files.write(
      `voice/${name}.words.json`,
      new TextEncoder().encode(JSON.stringify(scene.words)),
    );
    doc.scenes.push({
      index: scene.index,
      frames: scene.frames,
      text: texts[scene.index] ?? "",
      audio: `voice/${name}.wav`,
      words: `voice/${name}.words.json`,
    });
  }
  return doc;
}

/** Silence kept before the first word and after the last one. */
const LEAD_SECONDS = 0.15;
const TAIL_SECONDS = 0.4;

/** The recording as the voice of the video: cut by scene with what Whisper heard. */
async function ownVoice(
  ctx: OfficeContext,
  deps: VoiceDeps,
  file: string,
  texts: string[],
): Promise<OfficeResult> {
  const result = recordingResultSchema.safeParse(await readJson(ctx, RECORDING_RESULT_PATH));
  if (!result.success || result.data.file !== file) {
    // Still listening: pg-boss tries again.
    throw new OfficeFailure("Todavía no terminé de escuchar tu grabación.", true);
  }
  if (result.data.error) throw new OfficeFailure(result.data.error, false);
  const alignment = alignRecording(texts, result.data.heard);
  const problem = recordingProblem(alignment);
  if (problem) throw new OfficeFailure(problem, false);

  const pcm = await deps.decodeFile(`${ctx.mediaDir}/${file}`);
  const from = Math.max(0, (alignment.words[0]?.start ?? 0) - LEAD_SECONDS);
  const to = (alignment.words.at(-1)?.end ?? 0) + TAIL_SECONDS;
  const trimmed = pcm.subarray(Math.round(from * SAMPLE_RATE), Math.round(to * SAMPLE_RATE));
  const words = alignment.words.map((w) => ({
    word: w.word,
    start: Math.max(0, w.start - from),
    end: Math.max(0, w.end - from),
  }));
  const full = "voice/full.wav";
  await ctx.files.write(full, wavFromPcm(trimmed, SAMPLE_RATE));
  const doc = await writeScenes(ctx, splitScenes(trimmed, words, texts), texts, {
    fingerprint: `own:${file}`,
    voiceId: "own",
    model: "own",
    speed: null,
    characters: 0,
    full,
  });
  ctx.log.info("own voice cut", {
    match: Math.round(alignment.match * 100),
    seconds: Math.round(doc.totalFrames / VIDEO_FPS),
  });
  return { kind: "done", documents: [{ kind: "voice", data: doc, origin: "office" }] };
}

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
  chapterRanges,
  RECORDING_RESULT_PATH,
  RECORDING_UPLOAD_PATH,
  recordingPaths,
  recordingProblem,
  recordingResultSchema,
  recordingUploadSchema,
  type Script,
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
    if (script.chapters) return voiceLong(ctx, deps, script);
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
  const written = await writeSceneFiles(ctx, scenes, texts, "voice", 0);
  return {
    ...head,
    fps: VIDEO_FPS,
    totalFrames: written.reduce((n, s) => n + s.frames, 0),
    scenes: written,
  };
}

/** The WAV and words of each scene under `dir`; `offset`: the index of the first scene. */
async function writeSceneFiles(
  ctx: OfficeContext,
  scenes: ReturnType<typeof splitScenes>,
  texts: readonly string[],
  dir: string,
  offset: number,
): Promise<VoiceDoc["scenes"]> {
  const out: VoiceDoc["scenes"] = [];
  for (const scene of scenes) {
    const name = sceneName(scene.index);
    await ctx.files.write(`${dir}/${name}.wav`, wavFromPcm(scene.pcm, SAMPLE_RATE));
    await ctx.files.write(
      `${dir}/${name}.words.json`,
      new TextEncoder().encode(JSON.stringify(scene.words)),
    );
    out.push({
      index: offset + scene.index,
      frames: scene.frames,
      text: texts[scene.index] ?? "",
      audio: `${dir}/${name}.wav`,
      words: `${dir}/${name}.words.json`,
    });
  }
  return out;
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
  const take = await cutRecording(ctx, deps, file, RECORDING_RESULT_PATH, texts, "voice", 0);
  const doc: VoiceDoc = {
    fingerprint: `own:${file}`,
    voiceId: "own",
    model: "own",
    speed: null,
    characters: 0,
    full: take.full,
    fps: VIDEO_FPS,
    totalFrames: take.scenes.reduce((n, s) => n + s.frames, 0),
    scenes: take.scenes,
  };
  ctx.log.info("own voice cut", {
    match: take.match,
    seconds: Math.round(doc.totalFrames / VIDEO_FPS),
  });
  return { kind: "done", documents: [{ kind: "voice", data: doc, origin: "office" }] };
}

/** One recording (the whole video, or a chapter): trimmed, at −14 LUFS already, cut by scene. */
async function cutRecording(
  ctx: OfficeContext,
  deps: VoiceDeps,
  file: string,
  resultPath: string,
  texts: string[],
  dir: string,
  offset: number,
): Promise<{ scenes: VoiceDoc["scenes"]; full: string; match: number }> {
  const result = recordingResultSchema.safeParse(await readJson(ctx, resultPath));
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
  const full = `${dir}/full.wav`;
  await ctx.files.write(full, wavFromPcm(trimmed, SAMPLE_RATE));
  const scenes = await writeSceneFiles(ctx, splitScenes(trimmed, words, texts), texts, dir, offset);
  return { scenes, full, match: Math.round(alignment.match * 100) };
}

/**
 * A long video (ADR 0034): one take per chapter. The operator's recordings, if there is one for
 * every chapter; otherwise the AI voice, paying only for the chapters whose text changed.
 */
async function voiceLong(
  ctx: OfficeContext,
  deps: VoiceDeps,
  script: Script,
): Promise<OfficeResult> {
  const ranges = chapterRanges(script.chapters ?? [], script.scenes.length);
  const texts = ranges.map(({ from, to }) => script.scenes.slice(from, to).map((s) => s.narration));
  const dir = (c: number) => `voice/c${c + 1}`;

  const uploads = await Promise.all(
    ranges.map(async (_, c) =>
      recordingUploadSchema.safeParse(await readJson(ctx, recordingPaths(c + 1).upload)),
    ),
  );
  const missing = uploads.flatMap((u, c) => (u.success ? [] : [c + 1]));
  if (missing.length > 0 && missing.length < ranges.length) {
    throw new OfficeFailure(
      `Faltan tus grabaciones de los capítulos ${missing.join(", ")}: subilas o sacá las otras para usar la voz de la IA.`,
      false,
    );
  }
  if (missing.length === 0) {
    const scenes: VoiceDoc["scenes"] = [];
    const chapters: NonNullable<VoiceDoc["chapters"]> = [];
    for (const [c, { from }] of ranges.entries()) {
      const upload = uploads[c];
      if (!upload?.success) continue;
      const { file } = upload.data;
      const take = await cutRecording(
        ctx,
        deps,
        file,
        recordingPaths(c + 1).result,
        texts[c] ?? [],
        dir(c),
        from,
      );
      scenes.push(...take.scenes);
      chapters.push({ fingerprint: `own:${file}`, full: take.full, characters: 0 });
    }
    const doc: VoiceDoc = {
      fingerprint: `own:${chapters.map((c) => c.fingerprint).join("|")}`,
      voiceId: "own",
      model: "own",
      speed: null,
      characters: 0,
      full: chapters[0]?.full ?? "",
      fps: VIDEO_FPS,
      totalFrames: scenes.reduce((n, s) => n + s.frames, 0),
      chapters,
      scenes,
    };
    ctx.log.info("own voice cut", { chapters: chapters.length });
    return { kind: "done", documents: [{ kind: "voice", data: doc, origin: "office" }] };
  }

  const voice = await ctx.voice();
  if (!voice) {
    throw new OfficeFailure("El video no tiene voz: elegí una en el catálogo de voces.", false);
  }
  const settings = { voiceId: voice.externalId, model: DEFAULT_TTS_MODEL, speed: voice.speed };
  // Takes already paid: the last voice document, and the chapters a cut run left (`takes.json`).
  const sources = [
    voiceDocSchema.safeParse(await ctx.document("voice")),
    takesSchema.safeParse(await readJson(ctx, TAKES)),
  ].flatMap((r) => (r.success ? [r.data] : []));
  // Sent back to the voice: the operator wants another take of everything.
  const retake = ctx.video.rejectionNote !== null;
  const scenes: VoiceDoc["scenes"] = [];
  const chapters: NonNullable<VoiceDoc["chapters"]> = [];
  let paid = 0;
  let model = settings.model;
  let durationMs = 0;
  for (const [c, { from }] of ranges.entries()) {
    const chapterTexts = texts[c] ?? [];
    const fingerprint = voiceFingerprint({ texts: chapterTexts, ...settings });
    const reused = retake
      ? undefined
      : await paidTake(ctx, sources, c, dir(c), { texts: chapterTexts, ...settings });
    if (reused) {
      scenes.push(...reused.scenes.map((s, k) => ({ ...s, index: from + k })));
      chapters.push(reused.chapter);
      continue;
    }
    if (!deps.tts) {
      throw new OfficeFailure("Falta ELEVENLABS_API_KEY en el .env de esta máquina.", false);
    }
    await ctx.progress({ detail: `Capítulo ${c + 1} de ${ranges.length}` });
    const made = await deps.tts.synthesize({ texts: chapterTexts, ...settings });
    // What was already paid stays on disk; the next run reuses it (same fingerprint).
    if (!made.ok) return failedTts(made.error);
    const pcm = await deps.decode(made.audio);
    const full = `${dir(c)}/full.mp3`;
    await ctx.files.write(full, made.audio);
    const written = await writeSceneFiles(
      ctx,
      splitScenes(pcm, made.words, chapterTexts),
      chapterTexts,
      dir(c),
      from,
    );
    scenes.push(...written);
    chapters.push({ fingerprint, full, characters: made.characters });
    paid += made.characters;
    model = made.model;
    durationMs += made.durationMs;
    // Saved after each paid chapter: a cut does not pay it twice.
    await saveChapterTake(ctx, chapters, scenes);
  }
  const doc: VoiceDoc = {
    fingerprint: voiceFingerprint({ texts: texts.flat(), ...settings }),
    ...settings,
    model,
    characters: chapters.reduce((n, c) => n + c.characters, 0),
    full: chapters[0]?.full ?? "",
    fps: VIDEO_FPS,
    totalFrames: scenes.reduce((n, s) => n + s.frames, 0),
    chapters,
    scenes,
  };
  ctx.log.info("long voice made", { chapters: chapters.length, paid });
  const quota = paid > 0 ? ((await deps.tts?.quota?.()) ?? null) : null;
  return {
    kind: "done",
    documents: [{ kind: "voice", data: doc, origin: "office" }],
    usage: paid
      ? [
          {
            kind: "tts",
            quantity: paid,
            unit: "characters",
            durationMs,
            ...(quota ? { data: { quota } } : {}),
          },
        ]
      : [],
  };
}

/** The chapters already paid while a long video's voice is being made (a cut does not pay twice). */
const TAKES = "voice/takes.json";
const takesSchema = voiceDocSchema.pick({ chapters: true, scenes: true });

async function saveChapterTake(
  ctx: OfficeContext,
  chapters: NonNullable<VoiceDoc["chapters"]>,
  scenes: VoiceDoc["scenes"],
): Promise<void> {
  await ctx.files.write(TAKES, new TextEncoder().encode(JSON.stringify({ chapters, scenes })));
}

/** A take of chapter `c` already paid for this same text and voice, with its files on disk. */
async function paidTake(
  ctx: OfficeContext,
  sources: readonly Pick<VoiceDoc, "chapters" | "scenes">[],
  c: number,
  dir: string,
  input: VoiceInput,
): Promise<
  { chapter: NonNullable<VoiceDoc["chapters"]>[number]; scenes: VoiceDoc["scenes"] } | undefined
> {
  for (const source of sources) {
    const chapter = source.chapters?.[c];
    if (!chapter || !canReuseVoice(chapter.fingerprint, input)) continue;
    const scenes = source.scenes.filter((s) => s.audio.startsWith(`${dir}/`));
    if (scenes.length !== input.texts.length) continue;
    if (!(await ctx.files.read(scenes[0]?.audio ?? ""))) continue;
    return { chapter, scenes };
  }
  return undefined;
}

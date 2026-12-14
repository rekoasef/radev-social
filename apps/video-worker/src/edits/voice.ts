import {
  DEFAULT_TTS_MODEL,
  SAMPLE_RATE,
  splitScenes,
  type TtsError,
  type TtsProvider,
  type TtsQuota,
  VIDEO_FPS,
  wavFromPcm,
} from "@radev/ai";
import {
  canRunEditJob,
  type EditFailure,
  type EditVoiceJob,
  type VoiceInput,
  voiceFingerprint,
} from "@radev/core";
import {
  type Edit,
  type EditAsset,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import {
  type EditVoiceDoc,
  editPlanDocSchema,
  editVoiceDocSchema,
  editVoiceTexts,
  fitScenesToVoice,
  type HeardWord,
} from "@radev/video";
import type { Logger } from "../logger";

// `edit.voice` (ADR 0037, E6), after «Generar voz». With an ElevenLabs voice, the whole narration in
// ONE request (the intonation does not restart at every scene), cut by scene with the time of each
// word; the scenes where it does not fit are lengthened (approved by the operator on 2026-12-09).
// With the client's own recording, Whisper listens to it for the captions. The voice is paid: the
// same text with the same voice reuses the audio already made, also when the job was cut short
// after paying (`voice/take.json`).

export type VoiceEditDeps = {
  getEdit(id: string): Promise<Edit | null>;
  currentPlan(editId: string): Promise<{ version: number; data: unknown } | null>;
  currentVoice(editId: string): Promise<{ data: unknown } | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  /** The edit's ElevenLabs voice (its own or the default commercial one). */
  voice(edit: Edit): Promise<{ externalId: string; speed: number | null } | null>;
  /** Null without ELEVENLABS_API_KEY. */
  tts: TtsProvider | null;
  /** The take (MP3) as mono 16-bit PCM at 48 kHz, at −14 LUFS (ffmpeg). */
  decode(audio: Uint8Array): Promise<Int16Array>;
  /** The same from a file (absolute path). */
  decodeFile(path: string): Promise<Int16Array>;
  /** Whisper: when each word of a recording is said (absolute path). */
  listen(path: string): Promise<HeardWord[]>;
  /** Files of MEDIA_DIR, by relative path. */
  readFile(path: string): Promise<Uint8Array | undefined>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  absolute(path: string): string;
  /** Saves the documents and moves the edit back to the editor, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  /** The characters paid, for the month's count (and the quota left, if known). */
  recordTts(
    editId: string,
    usage: { characters: number; durationMs: number; quota: TtsQuota | null },
  ): Promise<void>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  /** A short new name for a take's folder (a new take never overwrites one the browser cached). */
  takeId(): string;
  now(): Date;
  log: Logger;
};

export type VoiceOutcome = "skipped" | "voiced" | "failed";

const TAKE = "voice/take.json";
const folder = (edit: Edit) => `edits/${edit.id}`;
const encode = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));

export async function voiceEdit(deps: VoiceEditDeps, job: EditVoiceJob): Promise<VoiceOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "voicing") return "skipped";

  const planDoc = await deps.currentPlan(edit.id);
  const plan = editPlanDocSchema.safeParse(planDoc?.data);
  if (!plan.success) return failed(deps, edit, "No se pudo leer el corte.", false);
  const assets = (await deps.listAssets(edit.id)).filter((a) => a.preparedAt && !a.problem);

  try {
    if (edit.voiceSource === "uploaded") return await ownVoice(deps, edit, assets);
    if (edit.voiceSource !== "elevenlabs") {
      return failed(deps, edit, "Esta edición va sin voz.", false);
    }

    const texts = editVoiceTexts(plan.data);
    if (texts.length === 0) {
      return failed(deps, edit, "Ninguna escena tiene relato: escribí qué dice la voz.", false);
    }
    const voice = await deps.voice(edit);
    if (!voice) return failed(deps, edit, "No hay ninguna voz elegida para esta edición.", false);
    const input: VoiceInput = {
      texts,
      voiceId: voice.externalId,
      model: DEFAULT_TTS_MODEL,
      speed: voice.speed,
    };
    const made = (await paidTake(deps, edit, input)) ?? (await newTake(deps, edit, input));
    if ("failure" in made) return failed(deps, edit, made.failure, true);

    // The scenes where the narration does not fit get longer: a new version of the plan.
    const seconds = new Map(assets.map((a) => [a.ref, a.kind === "video" ? a.seconds : null]));
    const fitted = fitScenesToVoice(plan.data, made, (ref) => seconds.get(ref) ?? null);
    const documents: EditDocumentOut[] = [{ kind: "voice", data: made, origin: "office" }];
    if (fitted.changed.length > 0) {
      const doc = editPlanDocSchema.parse({ ...fitted.plan, request: null });
      documents.push({ kind: "plan", data: doc, origin: "office" });
    }
    const outcome = await deps.complete(edit.id, documents);
    deps.log.info("edit voiced", { characters: made.characters, lengthened: fitted.changed });
    return outcome.ok ? "voiced" : "skipped";
  } catch (error) {
    deps.log.warn("edit voice failed", { error: error instanceof Error ? error.message : error });
    return failed(deps, edit, "No se pudo hacer la voz. Probá de nuevo.", true);
  }
}

/** A take already paid for this same text and voice, with its audio on disk. */
async function paidTake(
  deps: VoiceEditDeps,
  edit: Edit,
  input: VoiceInput,
): Promise<EditVoiceDoc | null> {
  const fingerprint = voiceFingerprint(input);
  const saved = await deps.currentVoice(edit.id);
  const leftover = await deps.readFile(`${folder(edit)}/${TAKE}`);
  const candidates = [saved?.data, leftover ? parseJson(leftover) : null];
  for (const candidate of candidates) {
    const doc = editVoiceDocSchema.safeParse(candidate);
    if (!doc.success || doc.data.fingerprint !== fingerprint) continue;
    const first = doc.data.parts[0];
    if (first && (await deps.readFile(`${folder(edit)}/${first.audio}`))) {
      deps.log.info("voice reused: the same text and voice as the last take");
      return doc.data;
    }
  }
  return null;
}

/** Pays ElevenLabs for the narration and cuts it by scene. */
async function newTake(
  deps: VoiceEditDeps,
  edit: Edit,
  input: VoiceInput,
): Promise<EditVoiceDoc | { failure: string }> {
  if (!deps.tts) return { failure: "Falta ELEVENLABS_API_KEY en el .env del servidor." };
  const made = await deps.tts.synthesize({
    texts: input.texts,
    voiceId: input.voiceId,
    model: input.model,
    speed: input.speed,
  });
  if (!made.ok) return { failure: ttsMessage(made.error) };

  const pcm = await deps.decode(made.audio);
  const scenes = splitScenes(pcm, made.words, input.texts);
  const take = `voice/${deps.takeId()}`;
  const parts: EditVoiceDoc["parts"] = [];
  for (const scene of scenes) {
    const audio = `${take}/p${String(scene.index + 1).padStart(2, "0")}.wav`;
    await deps.writeFile(`${folder(edit)}/${audio}`, wavFromPcm(scene.pcm, SAMPLE_RATE));
    parts.push({
      text: input.texts[scene.index] ?? "",
      audio,
      seconds: scene.frames / VIDEO_FPS,
      words: scene.words,
    });
  }
  const doc = editVoiceDocSchema.parse({
    source: "elevenlabs",
    fingerprint: voiceFingerprint(input),
    voiceId: input.voiceId,
    model: made.model,
    speed: input.speed,
    characters: made.characters,
    parts,
  });
  // Paid: kept on disk before anything else, so a cut job does not pay it twice.
  await deps.writeFile(`${folder(edit)}/${TAKE}`, encode(doc));
  const quota = (await deps.tts.quota?.()) ?? null;
  await deps.recordTts(edit.id, {
    characters: made.characters,
    durationMs: made.durationMs,
    quota,
  });
  deps.log.info("voice made", { characters: made.characters, parts: parts.length });
  return doc;
}

/** The client's recording: Whisper listens to it (for the captions); nothing is paid. */
async function ownVoice(
  deps: VoiceEditDeps,
  edit: Edit,
  assets: readonly EditAsset[],
): Promise<VoiceOutcome> {
  const recording = assets.find((a) => a.kind === "voice" && a.preparedFile);
  if (!recording?.preparedFile) {
    return failed(
      deps,
      edit,
      "No hay ningún audio de voz subido: subilo en «Sumar más material».",
      false,
    );
  }
  // `aligned`: what was heard before the aligned times (C1) was off by up to 1.6 s; it is heard again.
  // By the file's id, not its name: another audio uploaded after deleting this one takes its name.
  const fingerprint = `own:aligned:${recording.id}`;
  const saved = editVoiceDocSchema.safeParse((await deps.currentVoice(edit.id))?.data);
  const first = saved.success ? saved.data.parts[0] : undefined;
  let doc: EditVoiceDoc;
  if (
    saved.success &&
    saved.data.fingerprint === fingerprint &&
    first &&
    (await deps.readFile(`${folder(edit)}/${first.audio}`))
  ) {
    doc = saved.data;
  } else {
    const path = deps.absolute(recording.preparedFile);
    let heard: HeardWord[];
    try {
      heard = await deps.listen(path);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No pude escuchar tu audio.";
      return failed(deps, edit, message, false);
    }
    // At the same loudness as the AI voice (−14 LUFS), from the start: the cut was planned on it.
    const pcm = await deps.decodeFile(path);
    const audio = `voice/${deps.takeId()}/p01.wav`;
    await deps.writeFile(`${folder(edit)}/${audio}`, wavFromPcm(pcm, SAMPLE_RATE));
    doc = editVoiceDocSchema.parse({
      source: "uploaded",
      fingerprint,
      voiceId: null,
      model: "whisper",
      speed: null,
      characters: 0,
      parts: [
        {
          text: heard.map((w) => w.word).join(" "),
          audio,
          seconds: Math.max(0.1, pcm.length / SAMPLE_RATE),
          words: heard,
        },
      ],
    });
  }
  const outcome = await deps.complete(edit.id, [{ kind: "voice", data: doc, origin: "office" }]);
  deps.log.info("edit recording heard", { words: doc.parts[0]?.words.length ?? 0 });
  return outcome.ok ? "voiced" : "skipped";
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function ttsMessage(error: TtsError): string {
  switch (error.kind) {
    case "rate_limited":
      return "ElevenLabs está limitando los pedidos. Probá de nuevo en unos minutos.";
    case "no_credits":
      return `A ElevenLabs no le quedan créditos este mes (${error.message}). Volvé al editor y seguí; la voz, cuando haya créditos.`;
    default:
      return `La voz no salió: ${error.message} Probá de nuevo.`;
  }
}

async function failed(
  deps: VoiceEditDeps,
  edit: Edit,
  message: string,
  retryable: boolean,
): Promise<VoiceOutcome> {
  deps.log.warn("edit not voiced", { message });
  await deps.fail(edit.id, { stage: "voicing", message, retryable, at: deps.now() });
  return "failed";
}

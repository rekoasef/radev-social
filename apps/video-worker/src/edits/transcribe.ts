import { canRunEditJob, type EditFailure, type EditTranscribeJob } from "@radev/core";
import {
  type Edit,
  type EditAsset,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import {
  editTranscriptDocSchema,
  joinTranscripts,
  splitTranscript,
  type Transcript,
  transcriptWords,
} from "@radev/video";
import type { Logger } from "../logger";

// `edit.transcribe` (ADR 0037, C1): what is said in the recording of an on-camera video, by phrases
// and with the time of each word. It costs nothing but CPU. It listens to the prepared copy, the
// one the editor plays and the render cuts, so the times match. The same recording is heard once:
// adding more takes, or another recording (C10), does not start over (rule 8).

export type TranscribeEditDeps = {
  getEdit(id: string): Promise<Edit | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  currentTranscript(editId: string): Promise<{ data: unknown } | null>;
  /** Whisper, on a file by its absolute path. */
  transcribe(path: string): Promise<Transcript>;
  absolute(path: string): string;
  /** Saves the document and moves the edit on, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  now(): Date;
  log: Logger;
};

export type TranscribeOutcome = "skipped" | "transcribed" | "failed";

export async function transcribeEdit(
  deps: TranscribeEditDeps,
  job: EditTranscribeJob,
): Promise<TranscribeOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "transcribing") return "skipped";

  const failed = async (message: string, retryable: boolean): Promise<TranscribeOutcome> => {
    deps.log.warn("edit not transcribed", { message });
    await deps.fail(edit.id, { stage: "transcribing", message, retryable, at: deps.now() });
    return "failed";
  };

  // In the order they were uploaded, which is the one they have in the video.
  const recordings = (await deps.listAssets(edit.id)).flatMap((asset) =>
    asset.recording && asset.preparedFile && !asset.problem
      ? [{ assetId: asset.id, ref: asset.ref, file: asset.preparedFile }]
      : [],
  );
  if (recordings.length === 0) return failed("No está la grabación: volvé a subirla.", false);

  const documents: EditDocumentOut[] = [];
  const saved = editTranscriptDocSchema.safeParse((await deps.currentTranscript(edit.id))?.data);
  const known = saved.success ? splitTranscript(saved.data) : [];
  const same =
    known.length === recordings.length &&
    recordings.every((recording, i) => recording.assetId === known[i]?.assetId);
  if (!same) {
    const heard: ReturnType<typeof splitTranscript> = [];
    for (const { assetId, ref, file } of recordings) {
      const before = known.find((k) => k.assetId === assetId);
      if (before) {
        heard.push(before);
        continue;
      }
      const started = Date.now();
      let transcript: Transcript;
      try {
        transcript = await deps.transcribe(deps.absolute(file));
      } catch (error) {
        return failed(error instanceof Error ? error.message : "No pude escuchar el video.", true);
      }
      heard.push({ assetId, ref, transcript });
      deps.log.info("recording transcribed", {
        ref,
        seconds: transcript.seconds,
        phrases: transcript.phrases.length,
        words: transcriptWords(transcript).length,
        ms: Date.now() - started,
      });
    }
    const silent = heard.filter(({ transcript }) => transcriptWords(transcript).length === 0);
    if (silent.length > 0) {
      const which = heard.length > 1 ? ` (${silent.map((s) => s.ref).join(", ")})` : "";
      return failed(
        `No escuché a nadie hablando en la grabación${which}. Fijate si es el video correcto y si tiene sonido.`,
        false,
      );
    }
    documents.push({ kind: "transcript", data: joinTranscripts(heard), origin: "office" });
  }
  const outcome = await deps.complete(edit.id, documents);
  return outcome.ok ? "transcribed" : "skipped";
}

import { readMediaFile, removeMediaFile, writeMediaFile } from "@radev/db";
import {
  alignRecording,
  RECORDING_EXTENSIONS,
  RECORDING_MAX_BYTES,
  RECORDING_RESULT_PATH,
  RECORDING_UPLOAD_PATH,
  recordingProblem,
  recordingResultSchema,
  recordingUploadSchema,
} from "@radev/video";

// The operator's own recording of a script (ADR 0033). The web only stores the file and reads what
// the video-worker heard; listening is the worker's job (rule 5).

/** None: the AI voice will be used. */
export type RecordingState =
  | { state: "none" }
  | { state: "listening" }
  | { state: "ready"; match: number }
  | { state: "problem"; message: string };

const path = (videoId: string, file: string) => `videos/${videoId}/${file}`;

async function readJson(videoId: string, file: string): Promise<unknown> {
  const bytes = await readMediaFile(path(videoId, file));
  if (!bytes) return undefined;
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return undefined;
  }
}

/** What the recording is worth against the script as it is now (`texts`: one per scene). */
export function recordingState(
  upload: unknown,
  result: unknown,
  texts: readonly string[],
): RecordingState {
  const sent = recordingUploadSchema.safeParse(upload);
  if (!sent.success) return { state: "none" };
  const heard = recordingResultSchema.safeParse(result);
  if (!heard.success || heard.data.file !== sent.data.file) return { state: "listening" };
  if (heard.data.error) return { state: "problem", message: heard.data.error };
  const alignment = alignRecording(texts, heard.data.heard);
  const problem = recordingProblem(alignment);
  return problem
    ? { state: "problem", message: problem }
    : { state: "ready", match: alignment.match };
}

export async function loadRecording(
  videoId: string,
  texts: readonly string[],
): Promise<RecordingState> {
  return recordingState(
    await readJson(videoId, RECORDING_UPLOAD_PATH),
    await readJson(videoId, RECORDING_RESULT_PATH),
    texts,
  );
}

/** The extension of an audio file we accept, or why not. */
export function checkRecordingFile(
  name: string,
  size: number,
): { ok: true; extension: string } | { ok: false; message: string } {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (!(RECORDING_EXTENSIONS as readonly string[]).includes(extension)) {
    return { ok: false, message: `Subí un audio: ${RECORDING_EXTENSIONS.join(", ")}.` };
  }
  if (size === 0) return { ok: false, message: "El archivo está vacío." };
  if (size > RECORDING_MAX_BYTES) {
    return { ok: false, message: `El audio pesa más de ${RECORDING_MAX_BYTES / 1024 / 1024} MB.` };
  }
  return { ok: true, extension };
}

export async function saveRecording(
  videoId: string,
  extension: string,
  bytes: Uint8Array,
): Promise<void> {
  // A new name every time: what was heard of an older file never counts for this one.
  const file = `own/take-${Date.now()}.${extension}`;
  await writeMediaFile(path(videoId, file), bytes);
  await writeMediaFile(
    path(videoId, RECORDING_UPLOAD_PATH),
    new TextEncoder().encode(JSON.stringify({ file })),
  );
}

/** Back to the AI voice. The audio files stay on disk. */
export async function removeRecording(videoId: string): Promise<void> {
  await removeMediaFile(path(videoId, RECORDING_UPLOAD_PATH));
}

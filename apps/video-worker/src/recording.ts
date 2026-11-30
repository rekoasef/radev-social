import type { VideoRecordingJob } from "@radev/core";
import {
  type HeardWord,
  RECORDING_RESULT_PATH,
  RECORDING_UPLOAD_PATH,
  type RecordingResult,
  recordingResultSchema,
  recordingUploadSchema,
} from "@radev/video";

// The operator uploaded a recording of the script (ADR 0033): Whisper listens to it and what it
// heard is left next to it, for the desk and for the Voice office. Not an office: it never moves the
// video. Running it twice listens once (rule 8).

export type RecordingDeps = {
  read(videoId: string, path: string): Promise<Uint8Array | undefined>;
  write(videoId: string, path: string, bytes: Uint8Array): Promise<void>;
  /** Listens to a file of the video's media folder. */
  listen(videoId: string, path: string): Promise<HeardWord[]>;
};

function parse(bytes: Uint8Array | undefined): unknown {
  if (!bytes) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

export async function listenToRecording(
  deps: RecordingDeps,
  { videoId }: VideoRecordingJob,
): Promise<"done" | "failed" | "skipped"> {
  const upload = recordingUploadSchema.safeParse(
    parse(await deps.read(videoId, RECORDING_UPLOAD_PATH)),
  );
  if (!upload.success) return "skipped";
  const { file } = upload.data;
  const before = recordingResultSchema.safeParse(
    parse(await deps.read(videoId, RECORDING_RESULT_PATH)),
  );
  if (before.success && before.data.file === file && !before.data.error) return "skipped";

  let result: RecordingResult;
  try {
    result = { file, heard: await deps.listen(videoId, file) };
  } catch (error) {
    // Told on the desk: the operator uploads again.
    result = { file, heard: [], error: error instanceof Error ? error.message : String(error) };
  }
  await deps.write(
    videoId,
    RECORDING_RESULT_PATH,
    new TextEncoder().encode(JSON.stringify(result)),
  );
  return result.error ? "failed" : "done";
}

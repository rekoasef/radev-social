import { readMediaFile, removeMediaFile, writeMediaFile } from "@radev/db";
import {
  alignRecording,
  chapterRanges,
  RECORDING_EXTENSIONS,
  RECORDING_MAX_BYTES,
  recordingPaths,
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
  part?: number,
): Promise<RecordingState> {
  const paths = recordingPaths(part);
  return recordingState(
    await readJson(videoId, paths.upload),
    await readJson(videoId, paths.result),
    texts,
  );
}

/** One recording: the whole short video, or one chapter of a long one (`part` 1, 2…, ADR 0034). */
export type RecordingPart = {
  part?: number;
  label: string;
  /** The text to read, one scene per paragraph. */
  script: string;
  recording: RecordingState;
};

type Narrated = {
  chapters?: readonly { title: string; start: number }[];
  scenes: readonly { narration: string }[];
};

/** The recordings of a script: one for a short video, one per chapter for a long one. */
export async function loadRecordings(videoId: string, script: Narrated): Promise<RecordingPart[]> {
  if (!script.chapters) {
    const texts = script.scenes.map((s) => s.narration);
    return [
      {
        label: "El guion entero",
        script: texts.join("\n\n"),
        recording: await loadRecording(videoId, texts),
      },
    ];
  }
  const chapters = script.chapters;
  return Promise.all(
    chapterRanges(chapters, script.scenes.length).map(async ({ from, to }, c) => {
      const texts = script.scenes.slice(from, to).map((s) => s.narration);
      return {
        part: c + 1,
        label: `Capítulo ${c + 1}: ${chapters[c]?.title ?? ""}`,
        script: texts.join("\n\n"),
        recording: await loadRecording(videoId, texts, c + 1),
      };
    }),
  );
}

/**
 * What all the recordings mean for approving the script: none (the AI voice), ready (all of them),
 * or why not yet. A long video uses the operator's voice only with every chapter recorded.
 */
export function combineRecordings(parts: readonly RecordingPart[]): RecordingState {
  const states = parts.map((p) => p.recording);
  if (states.every((s) => s.state === "none")) return { state: "none" };
  const problem = parts.find((p) => p.recording.state === "problem");
  if (problem?.recording.state === "problem") {
    const where = parts.length > 1 ? `${problem.label.split(":")[0]}: ` : "";
    return { state: "problem", message: `${where}${problem.recording.message}` };
  }
  if (states.some((s) => s.state === "listening")) return { state: "listening" };
  const missing = parts.filter((p) => p.recording.state === "none");
  if (missing.length) {
    return {
      state: "problem",
      message: `Faltan las grabaciones de ${missing.map((p) => p.label.split(":")[0]?.toLowerCase()).join(", ")}: subilas, o sacá las otras para usar la voz de la IA.`,
    };
  }
  const matches = states.flatMap((s) => (s.state === "ready" ? [s.match] : []));
  return { state: "ready", match: Math.min(...matches) };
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
  part?: number,
): Promise<void> {
  const paths = recordingPaths(part);
  // A new name every time: what was heard of an older file never counts for this one.
  const file = `${paths.dir}/take-${Date.now()}.${extension}`;
  await writeMediaFile(path(videoId, file), bytes);
  await writeMediaFile(
    path(videoId, paths.upload),
    new TextEncoder().encode(JSON.stringify({ file })),
  );
}

/** Back to the AI voice. The audio files stay on disk. */
export async function removeRecording(videoId: string, part?: number): Promise<void> {
  await removeMediaFile(path(videoId, recordingPaths(part).upload));
}

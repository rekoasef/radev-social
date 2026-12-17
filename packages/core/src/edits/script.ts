// «Guion para grabar» (ADR 0044): what the on-camera script request is and how long a text takes to
// say. The script itself (its Zod schema, prompts and checks) lives in packages/video.

/** The lengths the operator picks, in seconds. */
export const RECORDING_SCRIPT_SECONDS = [30, 45, 60, 90] as const;
export type RecordingScriptSeconds = (typeof RECORDING_SCRIPT_SECONDS)[number];

export const isRecordingScriptSeconds = (value: number): value is RecordingScriptSeconds =>
  RECORDING_SCRIPT_SECONDS.some((s) => s === value);

/** The pace of a talk to camera: about 150 words a minute. */
export const SPOKEN_WORDS_PER_SECOND = 2.5;

/** The longest note for the AI («más corto», «arrancá con el precio»). */
export const MAX_SCRIPT_NOTE_CHARS = 300;

/** How many seconds a text takes to say, rounded. */
export function spokenSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.round(words / SPOKEN_WORDS_PER_SECOND);
}

/**
 * What the operator asked for and is being written (edits.script_request), or why it could not be.
 * Null when nothing is pending: the script is the edit's newest `script` document.
 */
export type EditScriptRequest = {
  status: "writing" | "failed";
  /** When it was asked (ISO): the job carries it, so a job of an older request does nothing. */
  at: string;
  seconds: RecordingScriptSeconds;
  /** What to change of the current script; null: a new one. */
  note: string | null;
  /** Why it failed, for the operator. */
  message?: string;
};

import type { EditStage } from "./constants";

// Jobs of the video-worker for the edits (ADR 0037). Names and payloads live here so the web and
// the worker agree without depending on each other (rule 1).

export const EDIT_JOBS = {
  /** Measures the uploaded files and makes the copies the editor and the render use. */
  prepare: "edit.prepare",
  /** On-camera videos: Whisper writes down what is said in the recording, and when. */
  transcribe: "edit.transcribe",
  /** The AI's cut (first one, a requested change or with new material) and its check. */
  plan: "edit.plan",
  /** On camera: the check of the composed cut, image and sound (ADR 0051). */
  review: "edit.review",
  /** «Generar voz»: ElevenLabs reads the narration, or Whisper listens to the uploaded voice. */
  voice: "edit.voice",
  /** «Exportar»: the final MP4 with the same composition as the editor's player. */
  render: "edit.render",
  /** On camera, before recording: the AI writes the script to read (ADR 0044). */
  script: "edit.script",
  /** Once approved: the text or the cover to publish it with (ADR 0045). */
  publish: "edit.publish",
} as const;

export type EditJobName = (typeof EDIT_JOBS)[keyof typeof EDIT_JOBS];

export type EditJob = { editId: string };
/** `assetId`: only that file, uploaded from the editor as `shows`; the edit stays where it is. */
export type EditPrepareJob = EditJob & { assetId?: string; shows?: string };
export type EditTranscribeJob = EditJob;
export type EditPlanJob = EditJob;
export type EditReviewJob = EditJob;
export type EditVoiceJob = EditJob;
export type EditRenderJob = EditJob;
/** `at`: the request it answers (edits.script_request.at); an older one is skipped. */
export type EditScriptJob = EditJob & { at: string };
/** `at`: the same, of edits.publish_request. */
export type EditPublishJob = EditJob & { at: string };

/** The job that works an edit at each of its working stages (the rest wait for the operator). */
export const EDIT_STAGE_JOB: Partial<Record<EditStage, EditJobName>> = {
  preparing: EDIT_JOBS.prepare,
  transcribing: EDIT_JOBS.transcribe,
  planning: EDIT_JOBS.plan,
  checking: EDIT_JOBS.review,
  voicing: EDIT_JOBS.voice,
  rendering: EDIT_JOBS.render,
};

/** One waiting job per edit and job: sending it twice queues it once (rule 8). */
export const editJobKey = (name: EditJobName, job: EditJob) =>
  `${name.replace(".", "-")}:${job.editId}`;
export const editPrepareKey = (job: EditPrepareJob) =>
  editJobKey(EDIT_JOBS.prepare, job) + (job.assetId ? `:${job.assetId}` : "");

/** Times in seconds. */
export const EDIT_QUEUE_OPTIONS = {
  // 2 GB of 4K HDR takes long on the server's two cores. Each file is kept when it is done, so a
  // second try only does what is missing.
  [EDIT_JOBS.prepare]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 90 * 60,
  },
  // Whisper on the CPU: 4.4 times the recording on the server (2026-12-14), more next to a render.
  [EDIT_JOBS.transcribe]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 3 * 60 * 60,
  },
  // Up to three AI calls of 8 minutes (cut, its correction and check; on camera, the catalog of the
  // takes instead of the check), waiting their turn for the lock.
  [EDIT_JOBS.plan]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 60 * 60,
  },
  // A few stills, the sound put together and heard by Whisper, and one AI call: it waits for the
  // render's and the AI's locks.
  [EDIT_JOBS.review]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 60 * 60,
  },
  // One ElevenLabs call (up to 5 minutes) or Whisper on a recording of about 90 s (7 minutes on the
  // server, about twice next to a render). A failure is
  // left on the edit for «Reintentar»: a retry by itself could pay the voice twice.
  [EDIT_JOBS.voice]: {
    retryLimit: 0,
    expireInSeconds: 45 * 60,
  },
  // One render at a time on the server (2 cores), shared with the documentaries: it may wait for
  // one of theirs. A render costs nothing, so a failure is tried once more.
  [EDIT_JOBS.render]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 3 * 60 * 60,
  },
  // Up to two short AI calls (the script and its correction), waiting their turn for the lock.
  [EDIT_JOBS.script]: {
    retryLimit: 1,
    retryDelay: 30,
    expireInSeconds: 30 * 60,
  },
  // A short AI call or one still, but the still may wait for a whole render to finish.
  [EDIT_JOBS.publish]: {
    retryLimit: 1,
    retryDelay: 30,
    expireInSeconds: 3 * 60 * 60,
  },
} as const;

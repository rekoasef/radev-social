// Jobs of the video-worker for the edits (ADR 0037). Names and payloads live here so the web and
// the worker agree without depending on each other (rule 1).

export const EDIT_JOBS = {
  /** Measures the uploaded files and makes the copies the editor and the render use. */
  prepare: "edit.prepare",
} as const;

export type EditPrepareJob = { editId: string };

/** One waiting job per edit: sending it twice queues it once (rule 8). */
export const editPrepareKey = (job: EditPrepareJob) => `edit-prepare:${job.editId}`;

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
} as const;

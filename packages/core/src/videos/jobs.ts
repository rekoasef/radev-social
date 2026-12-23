import type { WorkingStage } from "./constants";

// Jobs of the video-worker (pg-boss, docs/ARCHITECTURE.md §14.1): one queue per office. Names and
// payloads live here so the web and the worker agree without depending on each other (rule 1).

export const VIDEO_JOBS = {
  research: "video.research",
  sources: "video.sources",
  images: "video.images",
  script: "video.script",
  review: "video.review",
  voice: "video.voice",
  render: "video.render",
  package: "video.package",
  /** Adds a Commons image the operator asked for (script desk). Not an office. */
  pin: "video.pin",
  /** Adds an image the operator made with AI for one scene (ADR 0036). Not an office. */
  recreation: "video.recreation",
  recording: "video.recording",
  /** "Proponer ideas" and "Investigar temas" of a new video. */
  ideas: "video.ideas",
  /** «Redactar como regla»: the operator's request, written as a guide (ADR 0041). */
  guideDraft: "guide.draft",
  /** Draws again the still frames of the scenes the operator changed at the script desk. */
  frames: "video.frames",
  /** Cron: queues again the videos at a working stage that have no job (a lost send). */
  sweep: "video.sweep",
} as const;

export type VideoJobName = (typeof VIDEO_JOBS)[keyof typeof VIDEO_JOBS];

/** The queue of each office. */
export const OFFICE_JOB = {
  researching: VIDEO_JOBS.research,
  checking_sources: VIDEO_JOBS.sources,
  finding_images: VIDEO_JOBS.images,
  scripting: VIDEO_JOBS.script,
  checking_facts: VIDEO_JOBS.review,
  voicing: VIDEO_JOBS.voice,
  rendering: VIDEO_JOBS.render,
  packaging: VIDEO_JOBS.package,
} as const satisfies Record<WorkingStage, VideoJobName>;

/**
 * `stage`: the stage the job was queued for. If the video is no longer there when the job runs, the
 * job does nothing (rule 8). `limitAttempt` counts the reschedules after Claude's limit (0 the
 * first time): it sets the next backoff (rateLimitDelayMs).
 */
export type VideoOfficeJob = { videoId: string; stage: WorkingStage; limitAttempt: number };

/** One job per video, stage and attempt: sending it twice queues it once. */
export const videoOfficeKey = (job: VideoOfficeJob) =>
  `video:${job.videoId}:${job.stage}:${job.limitAttempt}`;

/** Listen to the recording the operator uploaded (ADR 0033). */
export type VideoRecordingJob = {
  videoId: string;
  /** The chapter of a long video (1, 2…, ADR 0034); none in a short one. */
  part?: number;
};
export type VideoPinJob = { videoId: string; title: string };
/** What the job leaves as its output, for the desk that asked. */
export type VideoPinResult =
  | { ok: true; imageId: string; message: string }
  | { ok: false; message: string };

/** An image the operator uploaded for a scene (ADR 0036); `file`, relative to the video's folder. */
export type VideoRecreationJob = { videoId: string; file: string };
/** Like a pin: the new image's id, for the desk to put it on its scene. */
export type VideoRecreationResult = VideoPinResult;

/** Every 10 minutes. */
export type VideoIdeasJob = { requestId: string };

export type GuideDraftJob = { draftId: string };

export type VideoFramesJob = { videoId: string };
/** One waiting job per video: a later edit is drawn by the same run (it draws what is missing). */
export const videoFramesKey = (job: VideoFramesJob) => `frames:${job.videoId}`;

export const VIDEO_SWEEP_CRON = "*/10 * * * *";

/** Queue settings, the same wherever the queue is created. Times in seconds. */
export const VIDEO_QUEUE_OPTIONS = {
  // Web search with up to 40 turns, 15 min per try, and a second try for a dossier with test data.
  // A long video (ADR 0034): the index and one research per chapter, each kept when it is done.
  [VIDEO_JOBS.research]: {
    retryLimit: 1,
    retryDelay: 120,
    retryBackoff: true,
    expireInSeconds: 120 * 60,
  },
  // Downloads every page of the dossier, 20 s each at most, and an AI reads what is missing: a long
  // video has about four times the pages.
  [VIDEO_JOBS.sources]: {
    retryLimit: 2,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 60 * 60,
  },
  // Two AI steps, ~40 searches and ~35 downloads, paused between calls: can take 15 minutes. A long
  // video does that for each chapter (each kept when done).
  [VIDEO_JOBS.images]: {
    retryLimit: 1,
    retryDelay: 120,
    retryBackoff: true,
    expireInSeconds: 120 * 60,
  },
  // Up to 4 internal tries of 10 min; a long video, that for each chapter (each kept when done).
  [VIDEO_JOBS.script]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 120 * 60,
  },
  [VIDEO_JOBS.review]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 15 * 60,
  },
  // T8: the voice (one request), the render of both formats (~8 min) and the package.
  [VIDEO_JOBS.voice]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 15 * 60,
  },
  // A long video (ADR 0034): up to 8 minutes in 16:9, ~18 minutes.
  [VIDEO_JOBS.render]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 90 * 60,
  },
  [VIDEO_JOBS.package]: {
    retryLimit: 1,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 20 * 60,
  },
  // One search and one download, with Commons' pauses and retries.
  [VIDEO_JOBS.pin]: { retryLimit: 1, retryDelay: 30, expireInSeconds: 10 * 60 },
  // Reads a file already on disk and makes its small copy.
  [VIDEO_JOBS.recreation]: { retryLimit: 1, retryDelay: 20, expireInSeconds: 5 * 60 },
  // Whisper on the server takes 4.4 times the recording: ~12 minutes for a chapter, about twice next
  // to a render.
  [VIDEO_JOBS.recording]: { retryLimit: 1, retryDelay: 30, expireInSeconds: 60 * 60 },
  // A research is up to 10 minutes, and it may wait for the office that holds the AI lock.
  [VIDEO_JOBS.ideas]: { retryLimit: 1, retryDelay: 60, expireInSeconds: 45 * 60 },
  // One short request, but it may wait for the office that holds the AI lock.
  [VIDEO_JOBS.guideDraft]: { retryLimit: 1, retryDelay: 30, expireInSeconds: 45 * 60 },
  // One bundle and a few stills: under a minute.
  [VIDEO_JOBS.frames]: { retryLimit: 1, retryDelay: 20, expireInSeconds: 10 * 60 },
  [VIDEO_JOBS.sweep]: { retryLimit: 0 },
} as const satisfies Record<
  VideoJobName,
  { retryLimit: number; retryDelay?: number; retryBackoff?: boolean; expireInSeconds?: number }
>;

// Values of the editing tables (ADR 0037): the operator's own footage, cut into a video. The
// database checks them; the state machine (./state-machine.ts) decides which stage follows which.
// Editing lives apart from the documentaries (`videos`): its stages and documents are different.

/**
 * How the video is made, chosen when creating the edit and never changed (ADR 0037): from takes the
 * AI puts together, or from one person talking to the camera, cut by what they say.
 */
export const EDIT_KINDS = ["takes", "camera"] as const;
export type EditKind = (typeof EDIT_KINDS)[number];

export const EDIT_KIND_LABELS = {
  takes: "Por tomas",
  camera: "A cámara",
} as const satisfies Record<EditKind, string>;

/**
 * `uploading`, the editor (`editing`) and the review of the exported video (`in_review`) wait for
 * the operator; the other working stages are a job of the video-worker.
 */
export const EDIT_STAGES = [
  "uploading",
  "preparing",
  "transcribing",
  "planning",
  // On camera (ADR 0051): the composed cut is looked at and measured before the operator sees it.
  "checking",
  "editing",
  "voicing",
  "rendering",
  "in_review",
  "approved",
  "archived",
] as const;
export type EditStage = (typeof EDIT_STAGES)[number];

/** Stages where a job of the video-worker is doing the work. */
export const EDIT_WORKING_STAGES = [
  "preparing",
  "transcribing",
  "planning",
  "checking",
  "voicing",
  "rendering",
] as const satisfies readonly EditStage[];
export type EditWorkingStage = (typeof EDIT_WORKING_STAGES)[number];

/** Stages waiting for the operator's decision. */
export const EDIT_REVIEW_STAGES = ["editing", "in_review"] as const satisfies readonly EditStage[];

/** A new edit waits for its material. */
export const EDIT_INITIAL_STAGE = "uploading" as const satisfies EditStage;

/** One format per edit, vertical or horizontal (ADR 0037). */
export const EDIT_FORMATS = ["9x16", "16x9"] as const;
export type EditFormat = (typeof EDIT_FORMATS)[number];

export const EDIT_FORMAT_LABELS = {
  "9x16": "Vertical (9:16)",
  "16x9": "Horizontal (16:9)",
} as const satisfies Record<EditFormat, string>;

/**
 * Where the voice comes from: a voice of ElevenLabs reading the plan, the audio the operator
 * uploaded, or no voice at all (music and texts only).
 */
export const EDIT_VOICE_SOURCES = ["elevenlabs", "uploaded", "none"] as const;
export type EditVoiceSource = (typeof EDIT_VOICE_SOURCES)[number];

/** What an uploaded file is. Only videos and photos go in a scene. */
export const EDIT_ASSET_KINDS = ["video", "photo", "logo", "music", "voice"] as const;
export type EditAssetKind = (typeof EDIT_ASSET_KINDS)[number];

/** The kinds a scene can show. */
export const EDIT_SCENE_ASSET_KINDS = [
  "video",
  "photo",
] as const satisfies readonly EditAssetKind[];

/**
 * The documents an edit keeps in `edit_documents`, versioned like the documentaries'. Only on camera:
 * `transcript` (what is said) and `catalog` (what the other takes show); its `plan` has its own schema.
 */
export const EDIT_DOCUMENT_KINDS = [
  "transcript",
  "catalog",
  "plan",
  "check",
  "voice",
  "render",
  // On camera, before recording: the script to read (ADR 0044).
  "script",
  // Once approved: the title, description, hashtags and cover to publish it with (ADR 0045).
  "publish",
] as const;
export type EditDocumentKind = (typeof EDIT_DOCUMENT_KINDS)[number];

/** Limits of the first version (ADR 0037, approved by the operator on 2026-12-09). */
export const EDIT_MAX_FILE_BYTES = 500 * 1024 ** 2;
export const EDIT_MAX_TOTAL_BYTES = 2 * 1024 ** 3;
export const EDIT_MIN_SECONDS = 10;
export const EDIT_MAX_SECONDS = 90;
/** The originals are deleted this many days after the edit is approved; the final video stays. */
export const EDIT_ORIGINALS_KEEP_DAYS = 7;
/** Below this much free disk the panel recommends deleting old or unused media. */
export const DISK_WARNING_BYTES = 15 * 1024 ** 3;

export const EDIT_BRIEF_MAX = 2000;
export const EDIT_FACTS_MAX = 2000;
export const EDIT_NAME_MAX = 80;

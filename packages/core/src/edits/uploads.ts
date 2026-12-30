import {
  DISK_WARNING_BYTES,
  EDIT_MAX_FILE_BYTES,
  EDIT_MAX_TOTAL_BYTES,
  type EditAssetKind,
  type EditKind,
  type EditStage,
  type EditVoiceSource,
} from "./constants";

// What the operator can upload to an edit, and how a big file travels: in parts of 8 MB that the
// web appends to the file on disk (ADR 0037). A repeated part is ignored and a lost one is sent
// again, so a 500 MB video never sits whole in the web's memory and a cut does not start it over.

/** The places of the upload page. `recording`: the person talking, in an on-camera video. */
export const EDIT_UPLOAD_ZONES = ["recording", "media", "logo", "music", "voice"] as const;
export type EditUploadZone = (typeof EDIT_UPLOAD_ZONES)[number];

export const EDIT_UPLOAD_CHUNK_BYTES = 8 * 1024 ** 2;
export const EDIT_FILE_NAME_MAX = 200;

type FileType = { kind: "video" | "image" | "audio"; mime: string };

const FILE_TYPES: Record<string, FileType> = {
  mp4: { kind: "video", mime: "video/mp4" },
  mov: { kind: "video", mime: "video/quicktime" },
  m4v: { kind: "video", mime: "video/x-m4v" },
  webm: { kind: "video", mime: "video/webm" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  png: { kind: "image", mime: "image/png" },
  webp: { kind: "image", mime: "image/webp" },
  mp3: { kind: "audio", mime: "audio/mpeg" },
  m4a: { kind: "audio", mime: "audio/mp4" },
  wav: { kind: "audio", mime: "audio/wav" },
  aac: { kind: "audio", mime: "audio/aac" },
  ogg: { kind: "audio", mime: "audio/ogg" },
};

/** The extensions each zone takes, for the file picker. */
export const EDIT_ZONE_EXTENSIONS = {
  recording: ["mp4", "mov", "m4v", "webm"],
  media: ["mp4", "mov", "m4v", "webm", "jpg", "jpeg", "png", "webp"],
  logo: ["png", "jpg", "jpeg", "webp"],
  music: ["mp3", "m4a", "wav", "aac", "ogg"],
  voice: ["mp3", "m4a", "wav", "aac", "ogg"],
} as const satisfies Record<EditUploadZone, readonly string[]>;

/** Zones that take a single file: a second one replaces nothing, it is refused. */
const SINGLE: Partial<Record<EditUploadZone, { kind: EditAssetKind; label: string }>> = {
  logo: { kind: "logo", label: "un logo" },
  music: { kind: "music", label: "una música" },
  voice: { kind: "voice", label: "un audio de voz" },
};

/** The recordings of an on-camera video: Whisper listens to all of them. */
export const EDIT_RECORDINGS_MAX = 4;

export type EditUploadInput = {
  zone: EditUploadZone;
  name: string;
  bytes: number;
  /** What the edit's files already weigh. */
  usedBytes: number;
  /** The kinds already uploaded, to keep a single logo, music and voice. */
  existingKinds: readonly EditAssetKind[];
  /** How many recordings an on-camera video has already (up to `EDIT_RECORDINGS_MAX`). */
  recordings: number;
  editKind: EditKind;
  voiceSource: EditVoiceSource;
  hasBrand: boolean;
};

export type EditUploadCheck =
  | { ok: true; kind: EditAssetKind; extension: string; mime: string; name: string }
  | { ok: false; message: string };

const extensionOf = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/**
 * Whether an edit takes files of a zone (null: of any) at its stage: while the material is uploaded
 * or, on camera, from the editor, a picture or a take to show (ADR 0054).
 */
export const takesFiles = (
  edit: { stage: EditStage; kind: EditKind },
  zone: EditUploadZone | null,
): boolean =>
  edit.stage === "uploading" ||
  (edit.stage === "editing" && edit.kind === "camera" && (zone === null || zone === "media"));

/** Whether a file can start uploading, and what it is. Checked again when its last part arrives. */
export function checkEditUpload(input: EditUploadInput): EditUploadCheck {
  const refuse = (message: string): EditUploadCheck => ({ ok: false, message });
  const name = input.name.trim().slice(-EDIT_FILE_NAME_MAX);
  const extension = name.includes(".") ? extensionOf(name) : "";
  if (extension === "heic" || extension === "heif") {
    return refuse(
      `«${name}» es una foto HEIC: exportala como JPG. Desde el iPhone, subila con Safari, que la convierte sola.`,
    );
  }
  const type = FILE_TYPES[extension];
  const allowed: readonly string[] = EDIT_ZONE_EXTENSIONS[input.zone];
  if (!type || !allowed.includes(extension)) {
    return refuse(`«${name}» no va acá: se aceptan ${allowed.join(", ").toUpperCase()}.`);
  }
  if (input.zone === "recording" && input.editKind !== "camera") {
    return refuse("Esta edición es por tomas: la grabación va en las que son a cámara.");
  }
  if (input.zone === "recording" && input.recordings >= EDIT_RECORDINGS_MAX) {
    return refuse(`Ya subiste ${EDIT_RECORDINGS_MAX} grabaciones: borrá una para subir otra.`);
  }
  if (input.zone === "voice" && input.voiceSource !== "uploaded") {
    return refuse("Esta edición no va con tu audio de voz: lo elegiste al crearla.");
  }
  if (input.zone === "logo" && input.hasBrand) {
    return refuse("El logo sale de la marca de la edición.");
  }
  const single = SINGLE[input.zone];
  if (single && input.existingKinds.includes(single.kind)) {
    return refuse(`Ya subiste ${single.label}: borralo para subir otro.`);
  }
  if (input.bytes <= 0) return refuse(`«${name}» está vacío.`);
  if (input.bytes > EDIT_MAX_FILE_BYTES) {
    return refuse(
      `«${name}» pesa ${formatBytes(input.bytes)}: el máximo es ${formatBytes(EDIT_MAX_FILE_BYTES)} por archivo.`,
    );
  }
  if (input.usedBytes + input.bytes > EDIT_MAX_TOTAL_BYTES) {
    return refuse(
      `Con «${name}» la edición pasaría los ${formatBytes(EDIT_MAX_TOTAL_BYTES)} (llevás ${formatBytes(input.usedBytes)}).`,
    );
  }
  const kind: EditAssetKind =
    input.zone === "media" || input.zone === "recording"
      ? type.kind === "video"
        ? "video"
        : "photo"
      : input.zone;
  return { ok: true, kind, extension, mime: type.mime, name };
}

/**
 * What to do with a part that starts at `offset`, given the bytes already on disk: append it, skip
 * it (it already arrived: a retry after a lost answer) or refuse it (a gap: the browser goes on
 * from `received`).
 */
export function chunkAction(
  received: number,
  offset: number,
  length: number,
  total: number,
): "append" | "duplicate" | "gap" | "invalid" {
  if (length <= 0 || length > EDIT_UPLOAD_CHUNK_BYTES || offset < 0 || offset + length > total) {
    return "invalid";
  }
  if (offset === received) return "append";
  if (offset + length <= received) return "duplicate";
  return "gap";
}

/** «350 MB», «1,2 GB». */
export function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1).replace(".", ",").replace(/,0$/, "")} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** Below 15 GB free the panel recommends deleting old media (it never deletes by itself). */
export const isLowDisk = (freeBytes: number) => freeBytes < DISK_WARNING_BYTES;

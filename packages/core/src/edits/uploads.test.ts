import { describe, expect, it } from "vitest";
import { DISK_WARNING_BYTES, EDIT_MAX_FILE_BYTES, EDIT_MAX_TOTAL_BYTES } from "./constants";
import {
  checkEditUpload,
  chunkAction,
  EDIT_UPLOAD_CHUNK_BYTES,
  type EditUploadInput,
  formatBytes,
  isLowDisk,
} from "./uploads";

const MB = 1024 ** 2;
const base: EditUploadInput = {
  zone: "media",
  name: "IMG_9611.MOV",
  bytes: 40 * MB,
  usedBytes: 0,
  existingKinds: [],
  recordings: 0,
  editKind: "takes",
  voiceSource: "elevenlabs",
  hasBrand: false,
};

describe("the recording of an on-camera video", () => {
  const recording: EditUploadInput = { ...base, zone: "recording", editKind: "camera" };

  it("is a single video, and only in that kind of edit", () => {
    expect(checkEditUpload(recording)).toMatchObject({ ok: true, kind: "video" });
    expect(checkEditUpload({ ...recording, recordings: 3 })).toMatchObject({ ok: true });
    expect(checkEditUpload({ ...recording, recordings: 4 })).toMatchObject({ ok: false });
    expect(checkEditUpload({ ...recording, editKind: "takes" })).toMatchObject({ ok: false });
    expect(checkEditUpload({ ...recording, name: "foto.jpg" })).toMatchObject({ ok: false });
  });

  it("goes with other takes and photos", () => {
    const filler: EditUploadInput = { ...recording, zone: "media", recordings: 4 };
    expect(checkEditUpload(filler)).toMatchObject({ ok: true, kind: "video" });
  });
});

describe("what can be uploaded", () => {
  it("takes videos and photos of the phone in the media zone", () => {
    expect(checkEditUpload(base)).toEqual({
      ok: true,
      kind: "video",
      extension: "mov",
      mime: "video/quicktime",
      name: "IMG_9611.MOV",
    });
    expect(checkEditUpload({ ...base, name: "casa.JPG" })).toMatchObject({
      ok: true,
      kind: "photo",
    });
  });

  it("refuses a HEIC photo with how to fix it", () => {
    const result = checkEditUpload({ ...base, name: "IMG_1.HEIC" });
    expect(result).toEqual({
      ok: false,
      message:
        "«IMG_1.HEIC» es una foto HEIC: exportala como JPG. Desde el iPhone, subila con Safari, que la convierte sola.",
    });
  });

  it("refuses a file in the wrong zone", () => {
    expect(checkEditUpload({ ...base, zone: "music", name: "toma.mp4" })).toEqual({
      ok: false,
      message: "«toma.mp4» no va acá: se aceptan MP3, M4A, WAV, AAC, OGG.",
    });
    expect(checkEditUpload({ ...base, name: "notas.pdf" }).ok).toBe(false);
    expect(checkEditUpload({ ...base, name: "sin-extension" }).ok).toBe(false);
  });

  it("takes the operator's voice only if he chose it", () => {
    const voice = { ...base, zone: "voice" as const, name: "voz.m4a" };
    expect(checkEditUpload(voice).ok).toBe(false);
    expect(checkEditUpload({ ...voice, voiceSource: "uploaded" })).toMatchObject({
      ok: true,
      kind: "voice",
    });
  });

  it("takes a logo only without a brand, and a single logo, music and voice", () => {
    const logo = { ...base, zone: "logo" as const, name: "logo.png" };
    expect(checkEditUpload(logo)).toMatchObject({ ok: true, kind: "logo" });
    expect(checkEditUpload({ ...logo, hasBrand: true }).ok).toBe(false);
    expect(checkEditUpload({ ...logo, existingKinds: ["video", "logo"] })).toEqual({
      ok: false,
      message: "Ya subiste un logo: borralo para subir otro.",
    });
    const music = { ...base, zone: "music" as const, name: "tema.mp3" };
    expect(checkEditUpload({ ...music, existingKinds: ["music"] }).ok).toBe(false);
  });

  it("keeps 500 MB per file and 2 GB per edit", () => {
    expect(checkEditUpload({ ...base, bytes: EDIT_MAX_FILE_BYTES }).ok).toBe(true);
    expect(checkEditUpload({ ...base, bytes: EDIT_MAX_FILE_BYTES + 1 })).toEqual({
      ok: false,
      message: "«IMG_9611.MOV» pesa 500 MB: el máximo es 500 MB por archivo.",
    });
    expect(
      checkEditUpload({ ...base, usedBytes: EDIT_MAX_TOTAL_BYTES - 10 * MB, bytes: 20 * MB }),
    ).toEqual({
      ok: false,
      message: "Con «IMG_9611.MOV» la edición pasaría los 2 GB (llevás 2 GB).",
    });
    expect(checkEditUpload({ ...base, bytes: 0 }).ok).toBe(false);
  });
});

describe("parts of a file", () => {
  const total = 20 * MB;
  const part = EDIT_UPLOAD_CHUNK_BYTES;

  it("appends the next part, skips a repeated one and refuses a gap", () => {
    expect(chunkAction(0, 0, part, total)).toBe("append");
    expect(chunkAction(part, part, part, total)).toBe("append");
    expect(chunkAction(2 * part, part, part, total)).toBe("duplicate");
    expect(chunkAction(0, part, part, total)).toBe("gap");
  });

  it("refuses a part that is too big or past the end of the file", () => {
    expect(chunkAction(0, 0, part + 1, total)).toBe("invalid");
    expect(chunkAction(2 * part, 2 * part, part, total)).toBe("invalid");
    expect(chunkAction(0, 0, 0, total)).toBe("invalid");
  });
});

describe("sizes and disk", () => {
  it("writes sizes the Argentine way", () => {
    expect(formatBytes(350 * MB)).toBe("350 MB");
    expect(formatBytes(1.24 * 1024 ** 3)).toBe("1,2 GB");
    expect(formatBytes(2 * 1024 ** 3)).toBe("2 GB");
    expect(formatBytes(1000)).toBe("1 MB");
  });

  it("warns below 15 GB free", () => {
    expect(isLowDisk(DISK_WARNING_BYTES - 1)).toBe(true);
    expect(isLowDisk(DISK_WARNING_BYTES)).toBe(false);
  });
});

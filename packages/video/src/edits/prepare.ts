import type { EditAssetKind } from "@radev/core";
import { z } from "zod";

// What the worker does with each uploaded file before the AI and the editor see it (ADR 0037),
// as pure functions: it reads what ffprobe says and builds the ffmpeg commands. Running them is
// the worker's (apps/video-worker/src/edits).

/** The longest side of the copies: enough for 1080×1920 and light for the editor's player. */
export const PREPARED_MAX_SIDE = 1920;
/** The longest side of the editor's copy of a video. */
export const PROXY_MAX_SIDE = 1280;
/** The longest side of a prepared photo (it may be zoomed in slowly). */
export const PREPARED_PHOTO_SIDE = 2160;
/** The frames the AI and the plan's thumbnails see. */
export const FRAME_SIDE = 384;
const MAX_FRAMES = 40;
const MAX_RECORDING_FRAMES = 90;

const streamSchema = z.object({
  codec_type: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  color_transfer: z.string().optional(),
  tags: z.record(z.string(), z.string()).optional(),
  side_data_list: z.array(z.object({ rotation: z.number().optional() }).loose()).optional(),
});
const probeSchema = z.object({
  streams: z.array(streamSchema.loose()),
  format: z.object({ duration: z.string().optional() }).loose(),
});

export type EditProbe = {
  hasVideo: boolean;
  hasAudio: boolean;
  /** Null when the file has no duration (a photo). */
  seconds: number | null;
  /** As shown, with the phone's rotation applied. */
  width: number | null;
  height: number | null;
  /** HDR from a phone (PQ or HLG): it needs tone mapping or it looks washed out. */
  hdr: boolean;
};

/** The output of `ffprobe -print_format json -show_format -show_streams`, or null if unreadable. */
export function parseEditProbe(json: unknown): EditProbe | null {
  const parsed = probeSchema.safeParse(json);
  if (!parsed.success) return null;
  const video = parsed.data.streams.find((s) => s.codec_type === "video");
  const hasAudio = parsed.data.streams.some((s) => s.codec_type === "audio");
  const duration = Number(parsed.data.format.duration);
  const seconds = Number.isFinite(duration) && duration > 0 ? duration : null;
  if (!video && !hasAudio) return null;
  const rotation =
    video?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ??
    Number(video?.tags?.rotate ?? 0);
  const sideways = Math.abs(rotation) % 180 === 90;
  const width = video?.width ?? null;
  const height = video?.height ?? null;
  return {
    hasVideo: Boolean(video),
    hasAudio,
    seconds,
    width: sideways ? height : width,
    height: sideways ? width : height,
    hdr: ["smpte2084", "arib-std-b67"].includes(video?.color_transfer ?? ""),
  };
}

/** The probe command: JSON with streams and format. */
export const probeArgs = (input: string) => [
  "-v",
  "error",
  "-print_format",
  "json",
  "-show_format",
  "-show_streams",
  input,
];

/** Where the prepared copy of a file goes, inside the edit's folder. */
export function preparedPath(ref: string, kind: EditAssetKind): string {
  const extension = { video: "mp4", photo: "jpg", logo: "png", music: "m4a", voice: "m4a" }[kind];
  return `prepared/${ref}.${extension}`;
}

/** Where the editor's copy of a video goes, inside the edit's folder. */
export const proxyPath = (ref: string) => `proxy/${ref}.mp4`;

/** Where a frame of a video goes, inside the edit's folder (`frames/v2/3.5.jpg`). */
export const editFramePath = (ref: string, at: number) => `frames/${ref}/${at.toFixed(1)}.jpg`;

const fit = (side: number) =>
  `scale=w='min(${side},iw)':h='min(${side},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`;

/** Tone mapping of the phone's HDR to normal colors (the same chain of the spike's clips.py). */
const TONEMAP = [
  "zscale=t=linear:npl=203",
  "format=gbrpf32le",
  "zscale=p=bt709",
  "tonemap=hable:desat=0",
  "zscale=t=bt709:m=bt709:r=tv",
];

/**
 * The ffmpeg command that makes the prepared copies. A video gets two in one pass (the tone
 * mapping, the slow part, is done once):
 * - for the render: up to 1920 px, good quality, a key frame every 2 s;
 * - for the editor's player (`proxy`): up to 1280 px, lighter, a key frame every half second so
 *   it jumps anywhere at once.
 * Both with normal colors, H.264 and 30 frames per second. ffmpeg applies the phone's rotation
 * (videos and photos) before the filters.
 */
export function prepareArgs(
  kind: EditAssetKind,
  input: string,
  outputs: { prepared: string; proxy?: string },
  probe: EditProbe,
): string[] {
  const head = ["-v", "error", "-y", "-i", input];
  if (kind === "video") {
    if (!outputs.proxy) throw new Error("Un video necesita su copia para el editor.");
    const base = [
      fit(PREPARED_MAX_SIDE),
      ...(probe.hdr ? TONEMAP : []),
      "fps=30",
      "format=yuv420p",
    ];
    const graph = `[0:v:0]${base.join(",")},split=2[render][edit];[edit]${fit(PROXY_MAX_SIDE)}[proxy]`;
    const color = probe.hdr
      ? ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
      : [];
    const audio = (bitrate: string) =>
      probe.hasAudio
        ? ["-map", "0:a:0", "-c:a", "aac", "-b:a", bitrate, "-ar", "48000", "-ac", "2"]
        : ["-an"];
    const h264 = (crf: number, keyEvery: number) => [
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      String(crf),
      "-g",
      String(keyEvery),
      "-keyint_min",
      String(keyEvery),
      "-sc_threshold",
      "0",
      ...color,
      "-movflags",
      "+faststart",
    ];
    return [
      ...head,
      "-filter_complex",
      graph,
      "-threads",
      "2",
      "-map",
      "[render]",
      ...h264(22, 60),
      ...audio("160k"),
      outputs.prepared,
      "-map",
      "[proxy]",
      ...h264(28, 15),
      ...audio("96k"),
      outputs.proxy,
    ];
  }
  const output = outputs.prepared;
  if (kind === "photo") {
    return [...head, "-frames:v", "1", "-vf", fit(PREPARED_PHOTO_SIDE), "-q:v", "3", output];
  }
  if (kind === "logo") {
    return [...head, "-frames:v", "1", "-vf", fit(1024), output];
  }
  return [...head, "-vn", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", output];
}

/**
 * The seconds of a video the AI looks at: twice a second in a short take (where things happen,
 * as in the spike), spread out in a long one, never more than 40. A recording of somebody talking, once
 * a second: with one every four, the AI did not see what they pointed at (ADR 0053, D2).
 */
export function framePlan(seconds: number, recording = false): number[] {
  const most = recording ? MAX_RECORDING_FRAMES : MAX_FRAMES;
  const step = recording
    ? Math.max(1, seconds / most)
    : Math.max(seconds <= 20 ? 0.5 : Math.ceil(seconds / 24), seconds / most);
  const times: number[] = [];
  for (let at = 0.2; at < seconds - 0.05 && times.length < most; at += step) {
    times.push(Math.round(at * 10) / 10);
  }
  return times.length > 0 ? times : [0];
}

/**
 * One small frame of the editor's copy (its key frames make each seek quick). At 0 there is no
 * `-ss`: on a photo, ffmpeg seeks past its only frame and writes nothing, without an error.
 */
export const frameArgs = (input: string, at: number, output: string) => [
  "-v",
  "error",
  "-y",
  ...seekArgs(at),
  "-i",
  input,
  "-frames:v",
  "1",
  "-vf",
  `scale=${FRAME_SIDE}:${FRAME_SIDE}:force_original_aspect_ratio=decrease`,
  "-q:v",
  "5",
  output,
];

/** The long side of the frames where a finger is looked for: at 384 it was off by a quarter. */
export const LOOK_SIDE = 1000;

/** A big frame, to say where something is (ADR 0053). */
export const lookFrameArgs = (input: string, at: number, output: string) =>
  frameArgs(input, at, output).map((arg) =>
    arg.startsWith("scale=")
      ? `scale=${LOOK_SIDE}:${LOOK_SIDE}:force_original_aspect_ratio=decrease`
      : arg,
  );

/** `-ss` before the input, but not at 0 (a photo has one frame and the seek skips it). */
export const seekArgs = (at: number): string[] => (at > 0 ? ["-ss", at.toFixed(2)] : []);

/** Why a file cannot be used, for the operator, or null if it can. */
export function unusableReason(kind: EditAssetKind, probe: EditProbe | null): string | null {
  if (!probe) return "No se pudo leer el archivo: puede estar dañado o ser de un formato raro.";
  if ((kind === "video" || kind === "photo" || kind === "logo") && !probe.hasVideo) {
    return "No tiene imagen.";
  }
  if (kind === "video" && (probe.seconds === null || probe.seconds < 0.5)) {
    return "Dura menos de medio segundo.";
  }
  if ((kind === "music" || kind === "voice") && !probe.hasAudio) return "No tiene sonido.";
  return null;
}

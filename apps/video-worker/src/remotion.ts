import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type BeforeAfterProps,
  type CameraVideoProps,
  type CoverProps,
  coverFrame,
  type FrameProps,
  type VideoProbe,
} from "@radev/video";
import type {
  EditVideoProps,
  GraphicStillProps,
  PhotoVideoProps,
  ThumbProps,
} from "@radev/video/render";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";

// The real render (Remotion + Chrome) and the probe (ffprobe), apart from the office so the office
// is tested with fakes. Lessons of V0: Chrome without `font-render-hinting` (the text measures like
// the carousels), 2 browser tabs at once (the notebook's RAM), crf 23, ~4 min for 2 min of video.

/**
 * The cache of video frames that Remotion's compositor keeps while rendering. Unset, it takes half
 * of the machine's memory: on the server (11.6 GB, the worker capped at 6 GB) the compositor grew
 * to 4.4 GB next to Chrome and was killed every time (2026-12-28, ADR 0053 D0). With 1 GB, the
 * worker capped at 6 GB peaked at 5.4; 512 MB is ~64 frames of a 1080×1920 recording read forward.
 */
export const VIDEO_CACHE_BYTES = 512 * 1024 * 1024;

export type RenderJob = {
  props: PhotoVideoProps;
  /** The video's media folder: the images and audio are read from it (`staticFile`). */
  publicDir: string;
  /** Absolute path of the MP4. */
  outFile: string;
};

export type StillJob = { publicDir: string; outFile: string } & (
  | { composition?: "thumb"; props: ThumbProps }
  /** A scene's still frame: a half-size JPEG (for the AI and the desk, not for publishing). */
  | { composition: "frame"; props: FrameProps }
);

export type VideoRenderer = {
  /** One still each: the thumbnails (PNG) and the scenes' frames (JPEG). One bundle and one Chrome. */
  renderStills(jobs: readonly StillJob[]): Promise<void>;
  /** Renders every job with one bundle and one Chrome. Returns the milliseconds each took. */
  renderAll(
    jobs: readonly RenderJob[],
    onProgress?: (job: number, fraction: number) => void,
  ): Promise<number[]>;
};

/**
 * One bundle and one Chrome for `work`. Remotion leaves the bundle (with a copy of the video's
 * folder, ~140 MB) in the system's temp dir: it is removed after, even if the render fails.
 */
async function withStudio<T>(
  options: {
    publicDir: string;
    /** Links the folder into the bundle instead of copying it. */
    symlink?: boolean;
  },
  work: (serveUrl: string, browser: Awaited<ReturnType<typeof openBrowser>>) => Promise<T>,
): Promise<T> {
  const entryPoint = fileURLToPath(import.meta.resolve("@radev/video/render/entry"));
  const serveUrl = await bundle({
    entryPoint,
    publicDir: options.publicDir,
    symlinkPublicDir: options.symlink ?? false,
  });
  try {
    const browser = await openBrowser("chrome", {
      chromiumOptions: { flags: { "font-render-hinting": false } },
    });
    try {
      return await work(serveUrl, browser);
    } finally {
      await browser.close({ silent: true });
    }
  } finally {
    // With a linked folder, only the link inside goes, not the files.
    await rm(serveUrl, { recursive: true, force: true });
  }
}

export const remotionRenderer: VideoRenderer = {
  async renderStills(jobs) {
    const first = jobs[0];
    if (!first) return;
    await withStudio({ publicDir: first.publicDir }, async (serveUrl, browser) => {
      for (const job of jobs) {
        const inputProps = job.props as unknown as Record<string, unknown>;
        const composition = await selectComposition({
          serveUrl,
          id: job.composition ?? "thumb",
          inputProps,
          puppeteerInstance: browser,
        });
        await mkdir(dirname(job.outFile), { recursive: true });
        const frame = job.composition === "frame";
        await renderStill({
          composition,
          serveUrl,
          inputProps,
          frame: 0,
          output: job.outFile,
          puppeteerInstance: browser,
          ...(frame ? { imageFormat: "jpeg" as const, jpegQuality: 82, scale: 0.5 } : {}),
        });
      }
    });
  },

  async renderAll(jobs, onProgress) {
    const first = jobs[0];
    if (!first) return [];
    return withStudio({ publicDir: first.publicDir }, async (serveUrl, browser) => {
      const times: number[] = [];
      for (const [index, job] of jobs.entries()) {
        const inputProps = job.props as unknown as Record<string, unknown>;
        const composition = await selectComposition({
          serveUrl,
          id: "photos",
          inputProps,
          puppeteerInstance: browser,
        });
        await mkdir(dirname(job.outFile), { recursive: true });
        const started = Date.now();
        await renderMedia({
          composition,
          serveUrl,
          codec: "h264",
          crf: 23,
          outputLocation: job.outFile,
          inputProps,
          concurrency: 2,
          offthreadVideoCacheSizeInBytes: VIDEO_CACHE_BYTES,
          onProgress: ({ progress }) => onProgress?.(index, progress),
          puppeteerInstance: browser,
        });
        times.push(Date.now() - started);
      }
      return times;
    });
  },
};

/** Duration, size and bytes of a rendered video (ffprobe). */
export type EditRenderJob = (
  | { composition: "edit"; props: EditVideoProps }
  /** An on-camera video (ADR 0037, C4c). */
  | { composition: "camera"; props: CameraVideoProps }
  /** The recording next to the finished video. */
  | { composition: "before-after"; props: BeforeAfterProps }
) & {
  /** The edit's folder: its copies, voice and music are read from it (`staticFile`). */
  publicDir: string;
  /** Absolute path of the MP4. */
  outFile: string;
};

/**
 * An edit's video (ADR 0037, E7). The edit's folder is linked into the bundle, not copied: it holds
 * the originals (up to 2 GB) and the render only reads the copies.
 */
export async function renderEdit(
  job: EditRenderJob,
  onProgress?: (fraction: number) => void,
): Promise<number> {
  return withStudio({ publicDir: job.publicDir, symlink: true }, async (serveUrl, browser) => {
    const inputProps = job.props as unknown as Record<string, unknown>;
    const composition = await selectComposition({
      serveUrl,
      id: job.composition,
      inputProps,
      puppeteerInstance: browser,
    });
    await mkdir(dirname(job.outFile), { recursive: true });
    const started = Date.now();
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      crf: 21,
      outputLocation: job.outFile,
      inputProps,
      concurrency: 2,
      offthreadVideoCacheSizeInBytes: VIDEO_CACHE_BYTES,
      onProgress: ({ progress }) => onProgress?.(progress),
      puppeteerInstance: browser,
    });
    return Date.now() - started;
  });
}

type CameraJob = { props: CameraVideoProps; publicDir: string };

/** Some frames of an on-camera video, half size, for the check to look at (ADR 0051). */
export const renderCameraStills = (
  job: CameraJob & { frames: readonly number[] },
): Promise<Uint8Array[]> => renderStills({ ...job, id: "camera", scale: 0.5 });

/** Some frames of a graphic alone, for its designer to look at it (ADR 0053, D5). */
export const renderGraphicStills = (job: {
  props: GraphicStillProps;
  publicDir: string;
  frames: readonly number[];
}): Promise<Uint8Array[]> => renderStills({ ...job, id: "graphic", scale: 0.75 });

async function renderStills(job: {
  id: "camera" | "graphic";
  props: unknown;
  publicDir: string;
  frames: readonly number[];
  scale: number;
}): Promise<Uint8Array[]> {
  return withStudio({ publicDir: job.publicDir, symlink: true }, async (serveUrl, browser) => {
    const inputProps = job.props as Record<string, unknown>;
    const composition = await selectComposition({
      serveUrl,
      id: job.id,
      inputProps,
      puppeteerInstance: browser,
    });
    const stills: Uint8Array[] = [];
    for (const frame of job.frames) {
      const { buffer } = await renderStill({
        composition,
        serveUrl,
        inputProps,
        frame: Math.min(frame, composition.durationInFrames - 1),
        output: null,
        imageFormat: "jpeg",
        jpegQuality: 80,
        scale: job.scale,
        puppeteerInstance: browser,
      });
      if (!buffer) throw new Error("Remotion no devolvió el cuadro.");
      stills.push(buffer);
    }
    return stills;
  });
}

/** Only the sound of an on-camera video, as a WAV: much faster than the picture. */
export async function renderCameraSound(job: CameraJob & { outFile: string }): Promise<void> {
  await withStudio({ publicDir: job.publicDir, symlink: true }, async (serveUrl, browser) => {
    const inputProps = job.props as unknown as Record<string, unknown>;
    const composition = await selectComposition({
      serveUrl,
      id: "camera",
      inputProps,
      puppeteerInstance: browser,
    });
    await mkdir(dirname(job.outFile), { recursive: true });
    await renderMedia({
      composition,
      serveUrl,
      codec: "wav",
      outputLocation: job.outFile,
      inputProps,
      concurrency: 2,
      puppeteerInstance: browser,
    });
  });
}

/** An edit's cover (ADR 0045): one still of its video, clean, with the title. A JPEG: YouTube takes up to 2 MB. */
export async function renderEditCover(job: {
  props: CoverProps;
  second: number;
  publicDir: string;
  outFile: string;
}): Promise<void> {
  await withStudio({ publicDir: job.publicDir, symlink: true }, async (serveUrl, browser) => {
    const inputProps = job.props as unknown as Record<string, unknown>;
    const composition = await selectComposition({
      serveUrl,
      id: "cover",
      inputProps,
      puppeteerInstance: browser,
    });
    await mkdir(dirname(job.outFile), { recursive: true });
    await renderStill({
      composition,
      serveUrl,
      inputProps,
      frame: coverFrame(job.second, composition.durationInFrames),
      output: job.outFile,
      imageFormat: "jpeg",
      jpegQuality: 90,
      puppeteerInstance: browser,
    });
  });
}

export function probeVideo(file: string): Promise<VideoProbe> {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height:format=duration,size",
        "-of",
        "json",
        file,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const out: Buffer[] = [];
    ffprobe.stdout.on("data", (c: Buffer) => out.push(c));
    ffprobe.on("error", (e) => reject(new Error(`No se pudo correr ffprobe: ${e.message}`)));
    ffprobe.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffprobe terminó con ${code}`));
      try {
        const j = JSON.parse(Buffer.concat(out).toString()) as {
          streams?: { width?: number; height?: number }[];
          format?: { duration?: string; size?: string };
        };
        resolve({
          seconds: Number(j.format?.duration ?? 0),
          width: j.streams?.[0]?.width ?? 0,
          height: j.streams?.[0]?.height ?? 0,
          bytes: Number(j.format?.size ?? 0),
        });
      } catch {
        reject(new Error("ffprobe devolvió una salida ilegible."));
      }
    });
  });
}

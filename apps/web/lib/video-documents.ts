import "server-only";
import {
  canReuseVoice,
  formatsFor,
  VIDEO_FORMAT_FOLDERS,
  type VideoFormat,
  type VideoStyle,
} from "@radev/core";
import {
  getCurrentVideoDocument,
  getVideo,
  listVideoDocumentVersions,
  statMediaFile,
  type VideoDocument,
} from "@radev/db";
import {
  compactDossier,
  dossierSchema,
  framePath,
  imagesDocSchema,
  reviewSchema,
  sceneFrames,
  scriptSchema,
  sourcesSchema,
  voiceDocSchema,
} from "@radev/video";
import { z } from "zod";
import { db } from "./db";

// The documents behind the script desk, parsed (they were validated when saved; parsing gives the
// types and catches an old shape).

const reviewDocSchema = z.object({
  applied: reviewSchema.shape.fixes,
  rejected: z.array(z.unknown()),
  /** The second look of the Verification, at the drawn frames (older reviews have none). */
  frames: z
    .union([
      z.object({ status: z.literal("done"), frames: z.number(), applied: z.number() }),
      z.object({ status: z.literal("skipped"), reason: z.string() }),
    ])
    .optional(),
});

export type SceneFrames = { short?: string | null; normal?: string | null };

/**
 * The frames of the script as it is now: a URL per scene and format, or null if not drawn yet. Only
 * the video's formats have a key (ADR 0034, ADR 0039).
 */
async function loadFrames(
  videoId: string,
  script: z.infer<typeof scriptSchema>,
  candidates: z.infer<typeof imagesDocSchema>["candidates"],
  formats: readonly VideoFormat[],
  style: VideoStyle,
) {
  const url = async (path: string) =>
    (await statMediaFile(`videos/${videoId}/${path}`)) ? `/media/videos/${videoId}/${path}` : null;
  const frames = new Map<number, SceneFrames>();
  await Promise.all(
    sceneFrames(script, candidates, style).map(async ({ scene, key }) => {
      const urls = await Promise.all(formats.map((f) => url(framePath(key, f))));
      frames.set(
        scene,
        Object.fromEntries(formats.map((f, i) => [VIDEO_FORMAT_FOLDERS[f], urls[i] ?? null])),
      );
    }),
  );
  return frames;
}

export async function loadScriptDocuments(videoId: string) {
  const [video, scriptDoc, imagesDoc, dossierDoc, sourcesDoc, reviewDoc, versions, voiceDoc] =
    await Promise.all([
      getVideo(db, videoId),
      getCurrentVideoDocument(db, videoId, "script"),
      getCurrentVideoDocument(db, videoId, "images"),
      getCurrentVideoDocument(db, videoId, "dossier"),
      getCurrentVideoDocument(db, videoId, "sources"),
      getCurrentVideoDocument(db, videoId, "review"),
      listVideoDocumentVersions(db, videoId, "script"),
      getCurrentVideoDocument(db, videoId, "voice"),
    ]);
  const script = scriptSchema.safeParse(scriptDoc?.data);
  const images = imagesDocSchema.safeParse(imagesDoc?.data);
  const dossier = dossierSchema.safeParse(dossierDoc?.data);
  if (!video || !scriptDoc || !script.success || !images.success || !dossier.success) return null;
  const sources = sourcesSchema.safeParse(sourcesDoc?.data);
  const review = reviewDocSchema.safeParse(reviewDoc?.data);
  // The same test the Voice office makes: with the take's own voice, model and speed.
  const voice = voiceDocSchema.safeParse(voiceDoc?.data);
  const voiceReused =
    voice.success &&
    canReuseVoice(voice.data.fingerprint, {
      texts: script.data.scenes.map((s) => s.narration),
      voiceId: voice.data.voiceId,
      model: voice.data.model,
      speed: voice.data.speed,
    });
  const formats = formatsFor(video);
  const frames = await loadFrames(
    videoId,
    script.data,
    images.data.candidates,
    formats,
    video.style,
  );
  return {
    frames,
    formats,
    voiceReused,
    version: scriptDoc.version,
    script: script.data,
    images: images.data,
    dossier: dossier.data,
    dossierText: compactDossier(dossier.data).text,
    sources: sources.success ? sources.data : null,
    review: review.success ? review.data : null,
    beforeReview: scriptBeforeReview(versions, reviewDoc),
  };
}

/** The version the fact check read: the one before the version it wrote (same AI run). */
function scriptBeforeReview(versions: VideoDocument[], review: VideoDocument | null) {
  if (!review?.generationRunId) return null;
  const written = versions.findIndex((v) => v.generationRunId === review.generationRunId);
  const parsed = scriptSchema.safeParse(versions[written - 1]?.data);
  return written > 0 && parsed.success ? parsed.data : null;
}

import type { VideoRecreationJob, VideoRecreationResult } from "@radev/core";
import type { Video } from "@radev/db";
import {
  imageId,
  imagesDocSchema,
  RECREATION_MIN_WIDTH,
  recreationCandidate,
  smallImagePath,
} from "@radev/video";

// An image the operator made with AI for one scene (ADR 0036). The web only stored the upload and
// asked: measuring it and making its small copy happen here. It adds a new version of the `images`
// document with one more candidate, marked as a recreation; the desk then puts it on its scene. Not
// an office: it never moves the video. Running it twice adds the image once (rule 8).

export type RecreationDeps = {
  getVideo(id: string): Promise<Video | null>;
  images(videoId: string): Promise<unknown | null>;
  saveImages(videoId: string, data: Record<string, unknown>): Promise<void>;
  read(videoId: string, path: string): Promise<Uint8Array | undefined>;
  shrink(bytes: Uint8Array): Promise<Uint8Array>;
  sizeOf(bytes: Uint8Array): { width: number; height: number } | undefined;
  write(videoId: string, path: string, bytes: Uint8Array): Promise<void>;
};

const refused = (message: string): VideoRecreationResult => ({ ok: false, message });

export async function addRecreation(
  deps: RecreationDeps,
  job: VideoRecreationJob,
): Promise<VideoRecreationResult> {
  const video = await deps.getVideo(job.videoId);
  if (!video) return refused("Ese video no existe.");
  if (video.stage !== "script_review") {
    return refused("El video ya no está esperando tu aprobación del guion.");
  }
  const doc = imagesDocSchema.safeParse(await deps.images(video.id));
  if (!doc.success) return refused("El video no tiene la hoja de imágenes.");
  // The upload is the candidate's file: the same upload is the same candidate.
  const already = doc.data.candidates.find((c) => c.file === job.file);
  if (already) return { ok: true, imageId: already.id, message: "Ya estaba en la hoja." };

  const bytes = await deps.read(video.id, job.file);
  if (!bytes) return refused("No encuentro la imagen que subiste. Subila de nuevo.");
  const size = deps.sizeOf(bytes);
  if (!size) return refused("El archivo no es una imagen que se pueda leer.");
  if (size.width < RECREATION_MIN_WIDTH) {
    return refused(
      `La imagen tiene ${size.width} px de ancho: hace falta al menos ${RECREATION_MIN_WIDTH}.`,
    );
  }

  const next = Math.max(0, ...doc.data.candidates.map((c) => Number(c.id.slice(1)))) + 1;
  const id = imageId(next);
  await deps.write(video.id, smallImagePath(id), await deps.shrink(bytes));
  const candidate = recreationCandidate(id, job.file, size);
  await deps.saveImages(video.id, { candidates: [...doc.data.candidates, candidate] });
  return { ok: true, imageId: id, message: "Imagen sumada a la hoja." };
}

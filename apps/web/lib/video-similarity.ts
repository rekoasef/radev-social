import "server-only";
import { getChannelVideoDocs, listChannelVideoDocs, type Video } from "@radev/db";
import {
  checkSimilarity,
  SIMILARITY_WINDOW,
  type SimilarityReport,
  videoFingerprint,
} from "@radev/video";
import { db } from "./db";

/**
 * How much a video looks like the ones the channel made before it (ADR 0038). Pure code over the
 * documents: no AI. Null when the video has no script yet.
 */
export async function loadSimilarity(video: Video): Promise<SimilarityReport | null> {
  const current = await getChannelVideoDocs(db, video.id);
  if (!current || current.script === null) return null;
  const before = await listChannelVideoDocs(db, {
    brandId: video.brandId,
    excludeVideoId: video.id,
    createdBefore: video.createdAt,
    limit: SIMILARITY_WINDOW,
  });
  return checkSimilarity(videoFingerprint(current), before.map(videoFingerprint));
}

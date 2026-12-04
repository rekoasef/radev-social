import { getCurrentVideoDocument } from "@radev/db";
import { scriptSchema } from "@radev/video";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { queueRecording } from "@/lib/jobs";
import { deskVideo, refused } from "@/lib/video-desk-request";
import { checkRecordingFile, removeRecording, saveRecording } from "@/lib/video-recording";

// The operator's own recording of the script (ADR 0033).

/** Which recording: a long video has one per chapter (`?part=2`, ADR 0034); a short one, one. */
async function partOf(request: Request, video: { id: string; length: string }) {
  const raw = new URL(request.url).searchParams.get("part");
  if (video.length !== "long")
    return raw === null ? undefined : refused("Este video tiene un solo audio.");
  const chapters = scriptSchema.safeParse(
    (await getCurrentVideoDocument(db, video.id, "script"))?.data,
  );
  const count = chapters.success ? (chapters.data.chapters?.length ?? 0) : 0;
  const part = z.coerce.number().int().min(1).max(count).safeParse(raw);
  return part.success ? part.data : refused("Ese capítulo no existe.");
}

export async function POST(request: Request, { params }: RouteContext<"/videos/[id]/recording">) {
  const video = await deskVideo(request, (await params).id);
  if (video instanceof Response) return video;
  const part = await partOf(request, video);
  if (part instanceof Response) return part;
  const audio = (await request.formData().catch(() => null))?.get("audio");
  if (!(audio instanceof File)) return refused("No llegó ningún audio.");
  const checked = checkRecordingFile(audio.name, audio.size);
  if (!checked.ok) return refused(checked.message);
  await saveRecording(video.id, checked.extension, new Uint8Array(await audio.arrayBuffer()), part);
  await queueRecording(video.id, part);
  revalidatePath(`/videos/${video.id}`);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request, { params }: RouteContext<"/videos/[id]/recording">) {
  const video = await deskVideo(request, (await params).id);
  if (video instanceof Response) return video;
  const part = await partOf(request, video);
  if (part instanceof Response) return part;
  await removeRecording(video.id, part);
  revalidatePath(`/videos/${video.id}`);
  return Response.json({ ok: true });
}

import { writeMediaFile } from "@radev/db";
import { checkRecreationFile, recreationUploadPath } from "@radev/video";
import { queueRecreation } from "@/lib/jobs";
import { deskVideo, refused } from "@/lib/video-desk-request";

// An image the operator made with AI for a scene (ADR 0036). The web only stores it and asks: the
// video-worker measures it, makes its small copy and adds it to the sheet (rule 5).

export async function POST(request: Request, { params }: RouteContext<"/videos/[id]/recreation">) {
  const video = await deskVideo(request, (await params).id);
  if (video instanceof Response) return video;
  const image = (await request.formData().catch(() => null))?.get("image");
  if (!(image instanceof File)) return refused("No llegó ninguna imagen.");
  const checked = checkRecreationFile(image.name, image.size);
  if (!checked.ok) return refused(checked.message);
  const file = recreationUploadPath(Date.now(), checked.extension);
  await writeMediaFile(`videos/${video.id}/${file}`, new Uint8Array(await image.arrayBuffer()));
  const jobId = await queueRecreation(video.id, file);
  return jobId ? Response.json({ ok: true, jobId }) : refused("No se pudo encolar el pedido.", 503);
}

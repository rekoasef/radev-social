import { getVideo } from "@radev/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { queueRecording } from "@/lib/jobs";
import { requireOperator } from "@/lib/session";
import { checkRecordingFile, removeRecording, saveRecording } from "@/lib/video-recording";

// The operator's own recording of the script (ADR 0033). A route and not a Server Action: audio is
// bigger than an action takes.

const refused = (message: string, status = 400) => Response.json({ message }, { status });

/** The video, only while it waits at the script desk and only for a request from this panel. */
async function deskVideo(request: Request, id: string) {
  await requireOperator();
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || new URL(origin).host !== host) return refused("Pedido de otro sitio.", 403);
  const parsed = z.uuid().safeParse(id);
  const video = parsed.success ? await getVideo(db, parsed.data) : null;
  if (video?.stage !== "script_review") {
    return refused("El video ya no está esperando tu aprobación del guion.", 409);
  }
  return video;
}

export async function POST(request: Request, { params }: RouteContext<"/videos/[id]/recording">) {
  const video = await deskVideo(request, (await params).id);
  if (video instanceof Response) return video;
  const audio = (await request.formData().catch(() => null))?.get("audio");
  if (!(audio instanceof File)) return refused("No llegó ningún audio.");
  const checked = checkRecordingFile(audio.name, audio.size);
  if (!checked.ok) return refused(checked.message);
  await saveRecording(video.id, checked.extension, new Uint8Array(await audio.arrayBuffer()));
  await queueRecording(video.id);
  revalidatePath(`/videos/${video.id}`);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request, { params }: RouteContext<"/videos/[id]/recording">) {
  const video = await deskVideo(request, (await params).id);
  if (video instanceof Response) return video;
  await removeRecording(video.id);
  revalidatePath(`/videos/${video.id}`);
  return Response.json({ ok: true });
}

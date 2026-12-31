import { getCurrentEditDocument, getEdit, readMediaChunks, statMediaFile } from "@radev/db";
import { editDownloadName, editRenderDocSchema } from "@radev/video";
import { z } from "zod";
import { byteStream } from "@/lib/byte-stream";
import { db } from "@/lib/db";
import { requireOperator } from "@/lib/session";

// The exported video of an approved edit (ADR 0037, E7), as a download named after the edit. Read
// in chunks: one piece of the MP4 in memory at a time.

const refuse = (message: string, status: number) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(request: Request, { params }: RouteContext<"/edits/[id]/download">) {
  await requireOperator();
  const id = z.uuid().safeParse((await params).id);
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit || edit.stage === "archived") return refuse("Esa edición no existe.", 404);
  if (edit.stage !== "approved") return refuse("El video se descarga después de aprobarlo.", 409);
  const doc = editRenderDocSchema.safeParse(
    (await getCurrentEditDocument(db, edit.id, "render"))?.data,
  );
  // `?video=antes-despues`: the one with the recording next to it, if it was exported too.
  const wantsSecond = new URL(request.url).searchParams.get("video") === "antes-despues";
  const second = doc.success ? doc.data.beforeAfter : undefined;
  const file = wantsSecond
    ? second && "file" in second
      ? second.file
      : null
    : doc.success
      ? doc.data.file
      : null;
  const path = file ? `edits/${edit.id}/${file}` : null;
  const info = path ? await statMediaFile(path) : undefined;
  if (!path || !info) return refuse("No encontré el video exportado: exportalo de nuevo.", 404);

  const name = editDownloadName(wantsSecond ? `${edit.name} antes y despues` : edit.name);
  return new Response(byteStream(readMediaChunks(path)), {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(info.size),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

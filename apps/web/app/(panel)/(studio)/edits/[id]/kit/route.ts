import { getCurrentEditDocument, getEdit, statMediaFile } from "@radev/db";
import {
  editDownloadName,
  editRenderDocSchema,
  publishDocSchema,
  publishFullText,
} from "@radev/video";
import { z } from "zod";
import { byteStream } from "@/lib/byte-stream";
import { db } from "@/lib/db";
import { requireOperator } from "@/lib/session";
import { type ZipEntry, zipChunks } from "@/lib/video-package";

// The kit to publish an approved edit (ADR 0045) as a ZIP: the video, the text and, if it was made,
// the cover.

const refuse = (message: string, status: number) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(_request: Request, { params }: RouteContext<"/edits/[id]/kit">) {
  await requireOperator();
  const id = z.uuid().safeParse((await params).id);
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit || edit.stage === "archived") return refuse("Esa edición no existe.", 404);
  if (edit.stage !== "approved") return refuse("El paquete se descarga después de aprobar.", 409);
  const [renderDoc, publishDoc] = await Promise.all([
    getCurrentEditDocument(db, edit.id, "render"),
    getCurrentEditDocument(db, edit.id, "publish"),
  ]);
  const render = editRenderDocSchema.safeParse(renderDoc?.data);
  const kit = publishDocSchema.safeParse(publishDoc?.data);
  if (!kit.success) return refuse("Todavía no está el texto para publicar.", 409);

  const slug = editDownloadName(edit.name).replace(/\.mp4$/, "");
  const video = render.success ? `edits/${edit.id}/${render.data.file}` : null;
  const cover = kit.data.cover ? `edits/${edit.id}/${kit.data.cover.file}` : null;
  // Checked before the first byte: once the download starts there is no way to report an error.
  if (!video || !(await statMediaFile(video))) {
    return refuse("No encontré el video exportado: exportalo de nuevo.", 404);
  }
  if (cover && !(await statMediaFile(cover))) {
    return refuse("No encontré la portada: hacela de nuevo.", 404);
  }
  const entries: ZipEntry[] = [
    { name: `${slug}/${slug}.mp4`, path: video },
    ...(cover ? [{ name: `${slug}/portada.jpg`, path: cover }] : []),
    { name: `${slug}/texto.txt`, text: `${publishFullText(kit.data)}\n` },
  ];
  return new Response(byteStream(zipChunks(entries)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${slug}.zip"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

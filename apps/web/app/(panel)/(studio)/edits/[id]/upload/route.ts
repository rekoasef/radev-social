import { randomUUID } from "node:crypto";
import { checkEditUpload, EDIT_UPLOAD_CHUNK_BYTES, takesFiles } from "@radev/core";
import { editBytes, listEditAssets, writeMediaFile } from "@radev/db";
import { db } from "@/lib/db";
import { uploadStartSchema } from "@/lib/edit-form";
import { type UploadMeta, uploadPaths } from "@/lib/edit-paths";
import { NOT_TAKING, refused, uploadingEdit } from "@/lib/edit-request";

// Starts the upload of one file (ADR 0037): the limits are checked before a single byte arrives.
// The answer is the upload's id; the parts go to /edits/<id>/upload/<upload>.

export async function POST(request: Request, { params }: RouteContext<"/edits/[id]/upload">) {
  const edit = await uploadingEdit(request, (await params).id);
  if (edit instanceof Response) return edit;
  const input = uploadStartSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return refused("Pedido mal armado.");
  if (!takesFiles(edit, input.data.zone)) return refused(NOT_TAKING, 409);

  const assets = await listEditAssets(db, edit.id);
  const checked = checkEditUpload({
    zone: input.data.zone,
    name: input.data.name,
    bytes: input.data.size,
    usedBytes: await editBytes(db, edit.id),
    existingKinds: assets.map((asset) => asset.kind),
    recordings: assets.filter((asset) => asset.recording).length,
    editKind: edit.kind,
    voiceSource: edit.voiceSource,
    hasBrand: edit.brandId !== null,
  });
  if (!checked.ok) return refused(checked.message, 422);

  const uploadId = randomUUID();
  const meta: UploadMeta = {
    zone: input.data.zone,
    name: checked.name,
    size: input.data.size,
    kind: checked.kind,
    extension: checked.extension,
    mime: checked.mime,
    ...(input.data.shows ? { shows: input.data.shows } : {}),
  };
  await writeMediaFile(
    uploadPaths(edit.id, uploadId).meta,
    new TextEncoder().encode(JSON.stringify(meta)),
  );
  return Response.json({ uploadId, chunkBytes: EDIT_UPLOAD_CHUNK_BYTES });
}

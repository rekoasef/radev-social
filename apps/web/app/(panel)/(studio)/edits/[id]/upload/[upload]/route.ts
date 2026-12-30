import { checkEditUpload, chunkAction, takesFiles } from "@radev/core";
import {
  addEditAsset,
  appendMediaFile,
  editBytes,
  listEditAssets,
  moveMediaFile,
  readMediaFile,
  removeMediaFile,
  setEditAssetProblem,
  statMediaFile,
} from "@radev/db";
import { z } from "zod";
import { db } from "@/lib/db";
import { editFolder, uploadMetaSchema, uploadPaths } from "@/lib/edit-paths";
import { NOT_TAKING, refused, uploadingEdit } from "@/lib/edit-request";
import { queueEditAsset } from "@/lib/jobs";

// The parts of one file (PUT, `?offset=`) and its end (POST), ADR 0037. Every answer says how many
// bytes are on disk, so the browser always knows where to go on from: a repeated part is skipped,
// a gap is refused and a lost answer is harmless (rule 8).

type Context = RouteContext<"/edits/[id]/upload/[upload]">;

async function upload(request: Request, context: Context) {
  const { id, upload: uploadId } = await context.params;
  const edit = await uploadingEdit(request, id);
  if (edit instanceof Response) return edit;
  if (!z.uuid().safeParse(uploadId).success) return refused("Esa subida no existe.", 404);
  const paths = uploadPaths(edit.id, uploadId);
  const raw = await readMediaFile(paths.meta);
  const meta = uploadMetaSchema.safeParse(raw ? JSON.parse(raw.toString()) : null);
  if (!meta.success) return refused("Esa subida no existe o ya terminó.", 404);
  const received = (await statMediaFile(paths.part))?.size ?? 0;
  return { edit, uploadId, paths, meta: meta.data, received };
}

/** One part, at most 8 MB. */
export async function PUT(request: Request, context: Context) {
  const current = await upload(request, context);
  if (current instanceof Response) return current;
  const { paths, meta, received } = current;
  const offset = Number(new URL(request.url).searchParams.get("offset"));
  const bytes = new Uint8Array(await request.arrayBuffer());
  const action = Number.isInteger(offset)
    ? chunkAction(received, offset, bytes.length, meta.size)
    : "invalid";
  if (action === "invalid") return refused("Parte inválida.");
  if (action === "gap") return Response.json({ received }, { status: 409 });
  if (action === "append") await appendMediaFile(paths.part, bytes);
  return Response.json({ received: action === "append" ? received + bytes.length : received });
}

/** The end: the file takes its place in the edit with its short name (`v3`). */
export async function POST(request: Request, context: Context) {
  const current = await upload(request, context);
  if (current instanceof Response) return current;
  const { edit, uploadId, paths, meta, received } = current;
  if (received !== meta.size) {
    return refused(`Llegaron ${received} de ${meta.size} bytes: falta una parte.`, 409);
  }
  if (!takesFiles(edit, meta.zone)) return refused(NOT_TAKING, 409);
  // Checked again: another tab may have uploaded meanwhile.
  const assets = await listEditAssets(db, edit.id);
  const checked = checkEditUpload({
    zone: meta.zone,
    name: meta.name,
    bytes: meta.size,
    usedBytes: await editBytes(db, edit.id),
    existingKinds: assets.map((asset) => asset.kind),
    recordings: assets.filter((asset) => asset.recording).length,
    editKind: edit.kind,
    voiceSource: edit.voiceSource,
    hasBrand: edit.brandId !== null,
  });
  if (!checked.ok) {
    await Promise.all([removeMediaFile(paths.part), removeMediaFile(paths.meta)]);
    return refused(checked.message, 422);
  }
  const file = `${editFolder(edit.id)}/original/${uploadId}.${meta.extension}`;
  await moveMediaFile(paths.part, file);
  const asset = await addEditAsset(db, {
    editId: edit.id,
    kind: meta.kind,
    recording: meta.zone === "recording",
    originalName: meta.name,
    file,
    mime: meta.mime,
    bytes: meta.size,
  });
  await removeMediaFile(paths.meta);
  // From the editor nobody presses «Listo»: it is prepared at once.
  if (edit.stage === "editing") {
    const shows = meta.shows ?? meta.name;
    await queueEditAsset({ editId: edit.id, assetId: asset.id, shows }).catch(async (cause) => {
      console.error("edit: file not queued", cause);
      await setEditAssetProblem(db, asset.id, "No se pudo preparar. Subilo de nuevo.");
    });
  }
  return Response.json({ ok: true, ref: asset.ref } satisfies { ok: true; ref: string });
}

"use server";

import {
  createEdit,
  deleteEditAsset,
  getBrandById,
  getEdit,
  getVoiceById,
  removeMediaFile,
  removeMediaFolder,
  retryEdit,
  transitionEdit,
} from "@radev/db";
import { proxyPath } from "@radev/video";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { newEditSchema } from "@/lib/edit-form";
import { editFolder } from "@/lib/edit-paths";
import { queueEditJob } from "@/lib/jobs";
import { requireOperator } from "@/lib/session";

// The web only stores, changes the stage (through `transitionEdit`) and queues: the video-worker
// prepares the material (rule 5). ADR 0037.

export type EditActionState = { status: "idle" } | { status: "error"; message: string };

const error = (message: string): EditActionState => ({ status: "error", message });
const editId = z.uuid();

export async function createEditAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const input = newEditSchema.safeParse({
    name: form.get("name"),
    brief: form.get("brief"),
    facts: form.get("facts") ?? "",
    format: form.get("format"),
    voiceSource: form.get("voiceSource"),
    brandId: form.get("brandId") ?? "",
    voiceId: form.get("voiceId") ?? "",
  });
  if (!input.success) return error(input.error.issues[0]?.message ?? "Revisá los datos.");
  const { brandId, voiceId, voiceSource, ...rest } = input.data;
  if (brandId && !(await getBrandById(db, brandId))) return error("Esa marca no existe.");
  if (voiceSource === "elevenlabs") {
    const voice = voiceId ? await getVoiceById(db, voiceId) : null;
    if (!voice?.active) return error("Elegí una voz.");
  }
  const edit = await createEdit(db, {
    ...rest,
    voiceSource,
    brandId: brandId || null,
    voiceId: voiceSource === "elevenlabs" ? voiceId : null,
  });
  revalidatePath("/edits");
  redirect(`/edits/${edit.id}`);
}

/** «Listo, prepará el material»: the worker measures the files and makes their copies. */
export async function finishUploadingAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return error("Esa edición no existe.");
  const outcome = await transitionEdit(db, id.data, "uploaded");
  if (!outcome.ok) return error(outcome.reason);
  // If the queue is down the edit stays at «preparing» and the worker's sweep picks it up.
  await queueEditJob(id.data, "preparing").catch((cause) =>
    console.error("edit: not queued", cause),
  );
  revalidatePath(`/edits/${id.data}`);
  return { status: "idle" };
}

/** Takes a file out while the material is still being uploaded. */
export async function deleteEditAssetAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  const asset = editId.safeParse(form.get("assetId"));
  if (!id.success || !asset.success) return error("Ese archivo no existe.");
  const outcome = await deleteEditAsset(db, id.data, asset.data);
  if (!outcome.ok) return error(outcome.reason);
  const { file, preparedFile, ref } = outcome.asset;
  const proxy = `${editFolder(id.data)}/${proxyPath(ref)}`;
  await Promise.all(
    [file, preparedFile, proxy].flatMap((path) => (path ? [removeMediaFile(path)] : [])),
  );
  await removeMediaFolder(`${editFolder(id.data)}/frames/${outcome.asset.ref}`);
  revalidatePath(`/edits/${id.data}`);
  return { status: "idle" };
}

/** «Reintentar» after a failure of the preparation or of the AI's cut. */
export async function retryEditAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit) return error("Esa edición no existe.");
  if (!edit.failure || (edit.stage !== "preparing" && edit.stage !== "planning")) {
    return error("La edición no está frenada.");
  }
  await retryEdit(db, edit.id);
  await queueEditJob(edit.id, edit.stage);
  revalidatePath(`/edits/${edit.id}`);
  return { status: "idle" };
}

/** «Pedirle a la IA»: the operator's request goes with the current cut and the AI redoes it. */
export async function askAiAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return error("Esa edición no existe.");
  const outcome = await transitionEdit(db, id.data, "askAi", {
    note: String(form.get("note") ?? ""),
  });
  if (!outcome.ok) return error(outcome.reason);
  // If the queue is down the edit stays at «planning» and the worker's sweep picks it up.
  await queueEditJob(id.data, "planning").catch((cause) =>
    console.error("edit: not queued", cause),
  );
  revalidatePath(`/edits/${id.data}`);
  return { status: "idle" };
}

/** Back to the upload page (to fix the material, or to add more). */
export async function backToUploadAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return error("Esa edición no existe.");
  const outcome = await transitionEdit(db, id.data, "addMaterial");
  if (!outcome.ok) return error(outcome.reason);
  revalidatePath(`/edits/${id.data}`);
  return { status: "idle" };
}

/** «Descartar»: the edit leaves the list and its material is deleted at once (frees the disk). */
export async function discardEditAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return error("Esa edición no existe.");
  const outcome = await transitionEdit(db, id.data, "archive");
  if (!outcome.ok) return error(outcome.reason);
  await removeMediaFolder(editFolder(id.data));
  revalidatePath("/edits");
  redirect("/edits");
}

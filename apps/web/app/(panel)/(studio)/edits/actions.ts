"use server";

import { isEditWorkingStage } from "@radev/core";
import {
  createEdit,
  deleteEditAsset,
  type Edit,
  getBrandById,
  getCurrentEditDocument,
  getEdit,
  getEditDocumentVersion,
  getVoiceById,
  listEditAssets,
  removeMediaFile,
  removeMediaFolder,
  retryEdit,
  saveEditPlanByHand,
  setBrandFootageColor,
  setBrandVideoLook,
  transitionEdit,
} from "@radev/db";
import {
  type BeforeAfter,
  beforeAfterSchema,
  brandLookSchema,
  type CameraPlanDoc,
  cameraCatalogSchema,
  cameraExportProblems,
  cameraPlanDocSchema,
  canBeforeAfter,
  checkCameraPieces,
  checkCameraPlan,
  checkEditPlan,
  checkEditVoice,
  colorSchema,
  editPlanDocSchema,
  editTranscriptDocSchema,
  editVoiceTake,
  normalizeEditPlan,
  proxyPath,
  sameBeforeAfter,
  sameRecordings,
  strongWords,
} from "@radev/video";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { editPlanContext } from "@/lib/edit-cut";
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
    kind: form.get("kind"),
    name: form.get("name"),
    brief: form.get("brief"),
    facts: form.get("facts") ?? "",
    format: form.get("format"),
    // On camera the form does not ask: the voice is the recording's.
    voiceSource: form.get("kind") === "camera" ? "none" : form.get("voiceSource"),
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
  if (!edit.failure || !isEditWorkingStage(edit.stage)) {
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

/**
 * «Generar voz» (ADR 0037, E6): only now the voice is paid. The worker reads the saved plan, so the
 * editor asks to save first. With the client's recording, Whisper listens to it (free).
 */
export async function makeVoiceAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return error("Esa edición no existe.");
  const outcome = await transitionEdit(db, id.data, "makeVoice");
  if (!outcome.ok) return error(outcome.reason);
  // If the queue is down the edit stays at «voicing» and the worker's sweep picks it up.
  await queueEditJob(id.data, "voicing").catch((cause) => console.error("edit: not queued", cause));
  revalidatePath(`/edits/${id.data}`);
  return { status: "idle" };
}

/**
 * «Exportar» (ADR 0037, E7): the worker renders the saved plan. Nothing that `checkEditPlan` or
 * `checkEditVoice` finds goes out (a number not in the data, a voice that no longer matches).
 */
export async function exportEditAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  const edit = id.success ? await getEdit(db, id.data) : null;
  if (!edit) return error("Esa edición no existe.");
  if (edit.kind === "camera") {
    const problem = await cameraExportProblem(edit.id);
    if (problem) return error(problem);
    const wanted = readBeforeAfter(form);
    if (!wanted.success) {
      return error(`Revisá los textos del antes y después: ${wanted.error.issues[0]?.message}`);
    }
    const kept = await keepBeforeAfter(edit, canBeforeAfter(edit.format) ? wanted.data : null);
    return kept ? error(kept) : queueExport(edit.id);
  }
  const [planDoc, voiceDoc, assets] = await Promise.all([
    getCurrentEditDocument(db, edit.id, "plan"),
    getCurrentEditDocument(db, edit.id, "voice"),
    listEditAssets(db, edit.id),
  ]);
  const parsed = editPlanDocSchema.safeParse(planDoc?.data);
  if (!parsed.success) return error("No se pudo leer el corte guardado.");
  const plan = normalizeEditPlan(parsed.data, edit.format);
  const problems = [
    ...checkEditPlan(plan, editPlanContext(edit, assets)),
    ...checkEditVoice(plan, editVoiceTake(voiceDoc?.data), edit.voiceSource),
  ];
  if (problems.length > 0) return error(`Antes de exportar: ${problems[0]}`);
  return queueExport(edit.id);
}

async function queueExport(id: string): Promise<EditActionState> {
  const outcome = await transitionEdit(db, id, "export");
  if (!outcome.ok) return error(outcome.reason);
  // If the queue is down the edit stays at «rendering» and the worker's sweep picks it up.
  await queueEditJob(id, "rendering").catch((cause) => console.error("edit: not queued", cause));
  revalidatePath(`/edits/${id}`);
  return { status: "idle" };
}

/** «También el antes y después», with its texts; null: only the video. */
const readBeforeAfter = (form: FormData) =>
  beforeAfterSchema.nullable().safeParse(
    form.get("beforeAfter") === "on"
      ? {
          top: form.get("beforeAfterTop"),
          bottom: form.get("beforeAfterBottom"),
          call: String(form.get("beforeAfterCall") ?? "").trim() || null,
        }
      : null,
  );

/**
 * The choice stays in the cut, a new version only if it changed: a retry of the render, or the next
 * export, finds it there. Returns what stopped it.
 */
async function keepBeforeAfter(edit: Edit, wanted: BeforeAfter | null): Promise<string | null> {
  const doc = await getCurrentEditDocument(db, edit.id, "plan");
  const plan = cameraPlanDocSchema.safeParse(doc?.data);
  if (!doc || !plan.success) return "No se pudo leer el corte guardado.";
  if (sameBeforeAfter(plan.data.beforeAfter ?? null, wanted)) return null;
  const outcome = await saveEditPlanByHand(db, edit.id, doc.version, {
    ...plan.data,
    beforeAfter: wanted,
  });
  return outcome.ok ? null : outcome.reason;
}

/** What stops an on-camera cut from being exported: the talk itself, as the worker checks it. */
async function cameraExportProblem(id: string): Promise<string | null> {
  const [planDoc, transcriptDoc, catalogDoc] = await Promise.all([
    getCurrentEditDocument(db, id, "plan"),
    getCurrentEditDocument(db, id, "transcript"),
    getCurrentEditDocument(db, id, "catalog"),
  ]);
  const plan = cameraPlanDocSchema.safeParse(planDoc?.data);
  if (!plan.success) return "No se pudo leer el corte guardado.";
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  if (!transcript.success || !sameRecordings(plan.data, transcript.data)) {
    return "El corte es de otra grabación: pedile a la IA que lo arme de nuevo.";
  }
  const catalog = cameraCatalogSchema.safeParse(catalogDoc?.data);
  const [problem] = cameraExportProblems(
    plan.data,
    transcript.data,
    catalog.success ? catalog.data : { clips: [], moments: [] },
  );
  return problem ? `Antes de exportar: ${problem}` : null;
}

/** The exported video is good: ready to download (the originals go 7 days later). */
export async function approveEditAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  return simpleTransition(form, "approveVideo");
}

/** An approved video that needs another look (only while its originals are kept). */
export async function reopenEditAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  return simpleTransition(form, "reopen");
}

async function simpleTransition(
  form: FormData,
  event: "approveVideo" | "reopen" | "backToEditor",
): Promise<EditActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return error("Esa edición no existe.");
  const outcome = await transitionEdit(db, id.data, event);
  if (!outcome.ok) return error(outcome.reason);
  revalidatePath(`/edits/${id.data}`);
  revalidatePath("/edits");
  return { status: "idle" };
}

/** Back to the editor: after a failed voice (no credits), or from the review. */
export async function backToEditorAction(
  _previous: EditActionState,
  form: FormData,
): Promise<EditActionState> {
  return simpleTransition(form, "backToEditor");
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

export type SavePlanResult =
  | { ok: true; version: number; problems: string[] }
  | { ok: false; message: string; conflict: boolean };

const savePlanInput = z.object({
  editId,
  baseVersion: z.number().int().min(1),
  plan: z.unknown(),
});

/**
 * «Guardar» in the editor: the plan changed by hand becomes a new version (ADR 0037, E4). It is
 * validated with Zod (rule 4); what `checkEditPlan` finds (a number that is not in the data, a
 * video too short) does not stop the save: the editor shows it and «Exportar» will wait for it.
 */
export async function saveEditPlanAction(input: {
  editId: string;
  baseVersion: number;
  plan: unknown;
}): Promise<SavePlanResult> {
  await requireOperator();
  const parsed = savePlanInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Esa edición no existe.", conflict: false };
  const edit = await getEdit(db, parsed.data.editId);
  // An on-camera cut has another document (`saveCameraPlanAction`).
  if (edit?.kind !== "takes") {
    return { ok: false, message: "Esa edición no existe.", conflict: false };
  }
  const plan = editPlanDocSchema.safeParse(parsed.data.plan);
  if (!plan.success) {
    const issue = plan.error.issues[0];
    return {
      ok: false,
      message: `El plan no es válido${issue ? ` (${issue.path.join(" › ")}: ${issue.message})` : ""}.`,
      conflict: false,
    };
  }
  const doc = { ...normalizeEditPlan(plan.data, edit.format), request: null };
  return savePlan(edit, parsed.data.baseVersion, doc);
}

/** «Volver a esta versión»: an older plan saved again as the newest one. */
export async function restoreEditPlanAction(input: {
  editId: string;
  baseVersion: number;
  version: number;
}): Promise<SavePlanResult> {
  await requireOperator();
  const parsed = savePlanInput
    .omit({ plan: true })
    .extend({ version: z.number().int().min(1) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, message: "Esa versión no existe.", conflict: false };
  const edit = await getEdit(db, parsed.data.editId);
  const old = edit ? await getEditDocumentVersion(db, edit.id, "plan", parsed.data.version) : null;
  const plan = editPlanDocSchema.safeParse(old?.data);
  if (edit?.kind !== "takes" || !plan.success)
    return { ok: false, message: "Esa versión no existe.", conflict: false };
  const doc = { ...normalizeEditPlan(plan.data, edit.format), request: null };
  return savePlan(edit, parsed.data.baseVersion, doc);
}

async function savePlan(
  edit: NonNullable<Awaited<ReturnType<typeof getEdit>>>,
  baseVersion: number,
  doc: Record<string, unknown> & Parameters<typeof checkEditPlan>[0],
): Promise<SavePlanResult> {
  const outcome = await saveEditPlanByHand(db, edit.id, baseVersion, doc);
  if (!outcome.ok) return { ok: false, message: outcome.reason, conflict: outcome.conflict };
  const assets = await listEditAssets(db, edit.id);
  revalidatePath(`/edits/${edit.id}`);
  return {
    ok: true,
    version: outcome.doc.version,
    problems: checkEditPlan(doc, editPlanContext(edit, assets)),
  };
}

/**
 * «Guardar» of an on-camera cut changed from its text (ADR 0037, C3). Validated with Zod (rule 4)
 * and against the transcript: only words that were said, in their order, of the same recording. A
 * video too short or a take hardly seen does not stop the save: the editor shows it.
 */
export async function saveCameraPlanAction(input: {
  editId: string;
  baseVersion: number;
  plan: unknown;
}): Promise<SavePlanResult> {
  await requireOperator();
  const parsed = savePlanInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Esa edición no existe.", conflict: false };
  const plan = cameraPlanDocSchema.safeParse(parsed.data.plan);
  if (!plan.success) {
    const issue = plan.error.issues[0];
    return {
      ok: false,
      message: `El corte no es válido${issue ? ` (${issue.path.join(" › ")}: ${issue.message})` : ""}.`,
      conflict: false,
    };
  }
  return saveCameraPlan(parsed.data.editId, parsed.data.baseVersion, plan.data);
}

/** «Volver a esta versión» of an on-camera cut: an older one saved again as the newest. */
export async function restoreCameraPlanAction(input: {
  editId: string;
  baseVersion: number;
  version: number;
}): Promise<SavePlanResult> {
  await requireOperator();
  const parsed = savePlanInput
    .omit({ plan: true })
    .extend({ version: z.number().int().min(1) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, message: "Esa versión no existe.", conflict: false };
  const old = await getEditDocumentVersion(db, parsed.data.editId, "plan", parsed.data.version);
  const plan = cameraPlanDocSchema.safeParse(old?.data);
  if (!plan.success) return { ok: false, message: "Esa versión no existe.", conflict: false };
  return saveCameraPlan(parsed.data.editId, parsed.data.baseVersion, plan.data);
}

async function saveCameraPlan(
  editId: string,
  baseVersion: number,
  plan: CameraPlanDoc,
): Promise<SavePlanResult> {
  const edit = await getEdit(db, editId);
  if (edit?.kind !== "camera")
    return { ok: false, message: "Esa edición no existe.", conflict: false };
  const [transcriptDoc, catalogDoc] = await Promise.all([
    getCurrentEditDocument(db, edit.id, "transcript"),
    getCurrentEditDocument(db, edit.id, "catalog"),
  ]);
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  if (!transcript.success || !sameRecordings(plan, transcript.data)) {
    return {
      ok: false,
      message: "Ese corte es de otra grabación: recargá la página.",
      conflict: true,
    };
  }
  const wrong = checkCameraPieces(plan, transcript.data);
  if (wrong.length > 0) {
    return { ok: false, message: `El corte no es válido: ${wrong[0]?.message}`, conflict: false };
  }
  const doc = {
    ...plan,
    strong: [...strongWords(plan, transcript.data)],
    request: null,
  } satisfies CameraPlanDoc;
  const outcome = await saveEditPlanByHand(db, edit.id, baseVersion, doc);
  if (!outcome.ok) return { ok: false, message: outcome.reason, conflict: outcome.conflict };
  revalidatePath(`/edits/${edit.id}`);
  const catalog = cameraCatalogSchema.safeParse(catalogDoc?.data);
  return {
    ok: true,
    version: outcome.doc.version,
    problems: checkCameraPlan(
      doc,
      transcript.data,
      catalog.success ? catalog.data : { clips: [], moments: [] },
    ).map((p) => p.message),
  };
}

/**
 * «Guardar como el de la marca» (ADR 0043, K3): the color seen in an edit becomes the one every
 * new edit of its brand starts with. The edits already made keep theirs.
 */
export async function saveBrandColorAction(input: {
  editId: string;
  color: unknown;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  await requireOperator();
  const parsed = z.object({ editId: z.uuid(), color: colorSchema }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Ese color no es válido." };
  const edit = await getEdit(db, parsed.data.editId);
  if (!edit?.brandId) return { ok: false, message: "Esta edición no tiene marca." };
  const brand = await getBrandById(db, edit.brandId);
  if (!brand || brand.archivedAt)
    return { ok: false, message: "Esa marca no existe o está archivada." };
  await setBrandFootageColor(db, brand.id, parsed.data.color);
  revalidatePath(`/edits/${edit.id}`);
  revalidatePath(`/brands/${brand.slug}/identity`);
  return { ok: true };
}

/**
 * «Guardar como el estilo de la marca» (ADR 0054): how this video looks and sounds becomes how every
 * new on-camera video of its brand starts. null: the AI chooses again for each one.
 */
export async function saveBrandLookAction(input: {
  editId: string;
  look: unknown;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  await requireOperator();
  const parsed = z.object({ editId: z.uuid(), look: brandLookSchema.nullable() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Ese estilo no es válido." };
  const edit = await getEdit(db, parsed.data.editId);
  if (!edit?.brandId) return { ok: false, message: "Esta edición no tiene marca." };
  const brand = await getBrandById(db, edit.brandId);
  if (!brand || brand.archivedAt)
    return { ok: false, message: "Esa marca no existe o está archivada." };
  await setBrandVideoLook(db, brand.id, parsed.data.look);
  revalidatePath(`/edits/${edit.id}`);
  revalidatePath(`/brands/${brand.slug}/identity`);
  return { ok: true };
}

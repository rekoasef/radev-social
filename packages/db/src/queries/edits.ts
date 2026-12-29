import {
  canAdvanceEdit,
  checkRejectionNote,
  EDIT_INITIAL_STAGE,
  EDIT_SCENE_ASSET_KINDS,
  EDIT_WORKING_STAGES,
  type EditAssetKind,
  type EditCondition,
  type EditDocumentKind,
  type EditEvent,
  type EditFailure,
  type EditFormat,
  type EditKind,
  type EditPublishRequest,
  type EditScriptRequest,
  type EditStage,
  type EditVoiceSource,
  editEventNeedsNote,
  nextAssetRef,
  nextEditStage,
  type PauseReason,
  type RecordingScriptSeconds,
} from "@radev/core";
import { and, asc, count, desc, eq, exists, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import {
  type Edit,
  type EditAsset,
  type EditAssetFace,
  type EditAssetFrame,
  type EditDocument,
  type EditFailureRecord,
  editAssets,
  editDocuments,
  edits,
} from "../schema";
import type { Executor } from "./brand-assets";

// Edits with the operator's own footage (ADR 0037): the edit, its files and its documents.
// `transitionEdit` is the only code that writes `edits.stage` (CLAUDE.md, rule 2). Documents are
// validated with their Zod schema (packages/video) before they get here (rule 4).

/** See queries/videos.ts: a `for update` lock lasts as long as its transaction. */
const atomic = <T>(db: Executor, work: (tx: Executor) => Promise<T>): Promise<T> =>
  db.transaction(work);

/** The pause and failure of a row, as the `EditCondition` of packages/core. */
export function editCondition(
  row: Pick<Edit, "pausedAt" | "pauseReason" | "resumeAt" | "failure">,
): EditCondition {
  return {
    pausedAt: row.pausedAt,
    pauseReason: row.pauseReason,
    resumeAt: row.resumeAt,
    failure: row.failure ? { ...row.failure, at: new Date(row.failure.at) } : null,
  };
}

export type CreateEditInput = {
  kind: EditKind;
  name: string;
  brief: string;
  facts?: string;
  format: EditFormat;
  voiceSource: EditVoiceSource;
  brandId?: string | null;
  voiceId?: string | null;
};

/** A new edit waits for its material. */
export async function createEdit(db: Executor, input: CreateEditInput): Promise<Edit> {
  const [edit] = await db
    .insert(edits)
    .values({
      kind: input.kind,
      name: input.name.trim(),
      brief: input.brief.trim(),
      facts: (input.facts ?? "").trim(),
      format: input.format,
      voiceSource: input.voiceSource,
      brandId: input.brandId ?? null,
      voiceId: input.voiceId ?? null,
      stage: EDIT_INITIAL_STAGE,
    })
    .returning();
  if (!edit) throw new Error("No se pudo crear la edición.");
  return edit;
}

export async function getEdit(db: Executor, editId: string): Promise<Edit | null> {
  const [edit] = await db.select().from(edits).where(eq(edits.id, editId));
  return edit ?? null;
}

export function listEdits(
  db: Executor,
  filter: { stages?: readonly EditStage[] } = {},
): Promise<Edit[]> {
  const where = filter.stages?.length ? inArray(edits.stage, [...filter.stages]) : undefined;
  return db.select().from(edits).where(where).orderBy(desc(edits.createdAt));
}

export type EditTransitionOutcome =
  | { ok: true; from: EditStage; to: EditStage }
  | { ok: false; reason: string };

/**
 * Applies an event of the state machine to an edit, locking its row. A paused edit does not
 * advance (it can still be discarded); asking the AI for something needs a note; the material is
 * done only with at least one video or photo (on camera, with the recording). Moving to another stage clears the failure of the
 * old one. This is the only place that writes `edits.stage`.
 */
export async function transitionEdit(
  db: Executor,
  editId: string,
  event: EditEvent,
  options: { note?: string | null; now?: Date } = {},
): Promise<EditTransitionOutcome> {
  return atomic(db, async (tx) => {
    const now = options.now ?? new Date();
    const [edit] = await tx.select().from(edits).where(eq(edits.id, editId)).for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe." };

    const result = nextEditStage(edit.stage, event, edit.kind);
    if (!result.ok) return result;
    const advance = canAdvanceEdit(editCondition(edit), event, now);
    if (!advance.ok) return advance;

    // Without the originals nothing can be edited or rendered again: only the final video is left.
    if (event === "reopen" && edit.originalsDeletedAt) {
      return {
        ok: false,
        reason: "Los originales ya se borraron: esta edición no se puede volver a abrir.",
      };
    }

    // While the voice or the render is being made it is not left behind (the voice may be paid).
    if (event === "backToEditor" && edit.stage === "voicing" && !edit.failure) {
      return { ok: false, reason: "La voz se está generando: esperá a que termine." };
    }
    if (event === "backToEditor" && edit.stage === "rendering" && !edit.failure) {
      return { ok: false, reason: "El video se está renderizando: esperá a que termine." };
    }

    if (event === "uploaded") {
      const onCamera = edit.kind === "camera";
      const needed = onCamera
        ? eq(editAssets.recording, true)
        : inArray(editAssets.kind, [...EDIT_SCENE_ASSET_KINDS]);
      const [shown] = await tx
        .select({ n: count() })
        .from(editAssets)
        .where(and(eq(editAssets.editId, editId), needed));
      if (!shown?.n) {
        const reason = onCamera
          ? "Subí la grabación a cámara."
          : "Subí al menos un video o una foto.";
        return { ok: false, reason };
      }
    }

    let note = edit.note;
    if (editEventNeedsNote(event)) {
      const checked = checkRejectionNote(options.note);
      if (!checked.ok) return checked;
      note = checked.note;
    } else if (
      event === "export" ||
      event === "approveVideo" ||
      // The AI used the operator's request: it stays in the plan document, not on the edit.
      (event === "jobDone" && edit.stage === "planning")
    ) {
      note = null;
    }

    const changes: Partial<typeof edits.$inferInsert> = { note };
    if (result.to !== edit.stage) {
      Object.assign(changes, { stage: result.to, failure: null });
    }
    if (event === "approveVideo") changes.approvedAt = now;
    if (event === "reopen") changes.approvedAt = null;
    // A discarded edit is never worked on again: its pause is over.
    if (event === "archive")
      Object.assign(changes, { pausedAt: null, pauseReason: null, resumeAt: null });

    await tx.update(edits).set(changes).where(eq(edits.id, editId));
    return { ok: true, from: edit.stage, to: result.to };
  });
}

export type EditDocumentOut = Omit<AddEditDocumentInput, "editId">;

/**
 * A job finished: its documents are saved and the edit moves on, in one transaction. If the edit
 * cannot advance (archived or paused meanwhile), the documents are not kept either.
 */
export function completeEditJob(
  db: Executor,
  editId: string,
  documents: readonly EditDocumentOut[],
  /** `sendBack`: the check of a cut found something serious (ADR 0051). */
  options: { now?: Date; event?: "jobDone" | "sendBack" } = {},
): Promise<EditTransitionOutcome> {
  return atomic(db, async (tx) => {
    for (const doc of documents) await addEditDocument(tx, { ...doc, editId });
    const outcome = await transitionEdit(tx, editId, options.event ?? "jobDone", {
      now: options.now,
    });
    if (!outcome.ok) throw new JobNotCompleted(outcome.reason);
    return outcome;
  }).catch((error) => {
    if (error instanceof JobNotCompleted) return { ok: false as const, reason: error.message };
    throw error;
  });
}

class JobNotCompleted extends Error {}

// ───────────── condition (never the stage) ─────────────

const failureRecord = (failure: EditFailure): EditFailureRecord => ({
  ...failure,
  at: failure.at.toISOString(),
});

export async function recordEditFailure(
  db: Executor,
  editId: string,
  failure: EditFailure,
): Promise<void> {
  await db
    .update(edits)
    .set({ failure: failureRecord(failure) })
    .where(eq(edits.id, editId));
}

/**
 * «Reintentar»: clears the failure so the job can run again, and the problems of its files (a
 * conversion may have failed for a passing reason; an unreadable file is marked again).
 */
export async function retryEdit(db: Executor, editId: string): Promise<void> {
  await atomic(db, async (tx) => {
    await tx.update(edits).set({ failure: null }).where(eq(edits.id, editId));
    await tx
      .update(editAssets)
      .set({ problem: null })
      .where(and(eq(editAssets.editId, editId), isNull(editAssets.preparedAt)));
  });
}

export async function pauseEdit(
  db: Executor,
  editId: string,
  reason: PauseReason,
  now: Date,
  resumeAt: Date | null = null,
): Promise<void> {
  await db
    .update(edits)
    .set({ pausedAt: now, pauseReason: reason, resumeAt })
    .where(eq(edits.id, editId));
}

export async function resumeEdit(db: Executor, editId: string): Promise<void> {
  await db
    .update(edits)
    .set({ pausedAt: null, pauseReason: null, resumeAt: null })
    .where(eq(edits.id, editId));
}

// ───────────── files ─────────────

export type AddEditAssetInput = {
  editId: string;
  kind: EditAssetKind;
  /** The person talking, in an on-camera video. */
  recording?: boolean;
  originalName: string;
  /** Relative to MEDIA_DIR. */
  file: string;
  mime: string;
  bytes: number;
};

/** Saves an uploaded file with the next free short name of its kind (`v3`), locking the edit. */
export function addEditAsset(db: Executor, input: AddEditAssetInput): Promise<EditAsset> {
  return atomic(db, async (tx) => {
    const [locked] = await tx
      .select({ id: edits.id })
      .from(edits)
      .where(eq(edits.id, input.editId))
      .for("update");
    if (!locked) throw new Error("Esa edición no existe.");
    const taken = await tx
      .select({ ref: editAssets.ref })
      .from(editAssets)
      .where(eq(editAssets.editId, input.editId));
    const [asset] = await tx
      .insert(editAssets)
      .values({
        ...input,
        ref: nextAssetRef(
          input.kind,
          taken.map((t) => t.ref),
        ),
      })
      .returning();
    if (!asset) throw new Error("No se pudo guardar el archivo.");
    return asset;
  });
}

export function listEditAssets(db: Executor, editId: string): Promise<EditAsset[]> {
  return db
    .select()
    .from(editAssets)
    .where(eq(editAssets.editId, editId))
    .orderBy(asc(editAssets.createdAt));
}

export async function getEditAsset(db: Executor, assetId: string): Promise<EditAsset | null> {
  const [asset] = await db.select().from(editAssets).where(eq(editAssets.id, assetId));
  return asset ?? null;
}

/**
 * Takes a file out of an edit while it is still uploading (later the cut may use it). Returns the
 * deleted row, so the caller removes its file, or why it could not.
 */
export function deleteEditAsset(
  db: Executor,
  editId: string,
  assetId: string,
): Promise<{ ok: true; asset: EditAsset } | { ok: false; reason: string }> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .select({ stage: edits.stage })
      .from(edits)
      .where(eq(edits.id, editId))
      .for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe." };
    if (edit.stage !== "uploading") {
      return { ok: false, reason: "Solo se borran archivos mientras subís el material." };
    }
    const [asset] = await tx
      .delete(editAssets)
      .where(and(eq(editAssets.id, assetId), eq(editAssets.editId, editId)))
      .returning();
    return asset ? { ok: true, asset } : { ok: false, reason: "Ese archivo ya no está." };
  });
}

export type PreparedAsset = {
  seconds: number | null;
  width: number | null;
  height: number | null;
  /** Relative to MEDIA_DIR. */
  preparedFile: string;
  frames: EditAssetFrame[];
  /** Only a recording's. */
  faces: EditAssetFace[] | null;
};

/** The worker measured a file and made its copy. */
export async function setEditAssetPrepared(
  db: Executor,
  assetId: string,
  prepared: PreparedAsset,
  now = new Date(),
): Promise<void> {
  await db
    .update(editAssets)
    .set({ ...prepared, preparedAt: now, problem: null })
    .where(eq(editAssets.id, assetId));
}

/** The worker could not use a file: the reason is shown to the operator. */
export async function setEditAssetProblem(
  db: Executor,
  assetId: string,
  problem: string,
): Promise<void> {
  await db.update(editAssets).set({ problem }).where(eq(editAssets.id, assetId));
}

/**
 * Edits at a working stage that nobody touched for a while, to queue them again (the sweep). A
 * paused or failed edit is not stuck: it waits for its own reason.
 */
export function listStuckEdits(db: Executor, olderThan: Date): Promise<Edit[]> {
  return db
    .select()
    .from(edits)
    .where(
      and(
        inArray(edits.stage, [...EDIT_WORKING_STAGES]),
        isNull(edits.failure),
        isNull(edits.pausedAt),
        lt(edits.updatedAt, olderThan),
      ),
    );
}

/**
 * Approved edits whose originals are due to be deleted (approved before `approvedBefore`, 7 days
 * ago) and still have them.
 */
export function listEditsToClean(db: Executor, approvedBefore: Date): Promise<Edit[]> {
  return db
    .select()
    .from(edits)
    .where(
      and(
        eq(edits.stage, "approved"),
        lt(edits.approvedAt, approvedBefore),
        isNull(edits.originalsDeletedAt),
      ),
    );
}

/**
 * The worker deleted an approved edit's material (only the final video is left): the edit says
 * when, and its files no longer point anywhere. Only while it is still approved.
 */
export async function markEditOriginalsDeleted(
  db: Executor,
  editId: string,
  now = new Date(),
): Promise<boolean> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .update(edits)
      .set({ originalsDeletedAt: now })
      .where(
        and(eq(edits.id, editId), eq(edits.stage, "approved"), isNull(edits.originalsDeletedAt)),
      )
      .returning({ id: edits.id });
    if (!edit) return false;
    await tx
      .update(editAssets)
      .set({ file: null, preparedFile: null, frames: null })
      .where(eq(editAssets.editId, editId));
    return true;
  });
}

/** Total bytes of an edit's originals, for the 2 GB limit. */
export async function editBytes(db: Executor, editId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string | null>`sum(${editAssets.bytes})` })
    .from(editAssets)
    .where(eq(editAssets.editId, editId));
  return Number(row?.total ?? 0);
}

// ───────────── documents ─────────────

export type AddEditDocumentInput = {
  editId: string;
  kind: EditDocumentKind;
  /** Already validated with the document's Zod schema (rule 4). */
  data: Record<string, unknown>;
  origin: "office" | "operator";
  schemaVersion?: number;
  generationRunId?: string | null;
};

/** Saves a new version of a document, locking the edit so two jobs never take the same number. */
export function addEditDocument(db: Executor, input: AddEditDocumentInput): Promise<EditDocument> {
  return atomic(db, async (tx) => {
    const [locked] = await tx
      .select({ id: edits.id })
      .from(edits)
      .where(eq(edits.id, input.editId))
      .for("update");
    if (!locked) throw new Error("Esa edición no existe.");
    const [last] = await tx
      .select({ version: sql<number>`max(${editDocuments.version})` })
      .from(editDocuments)
      .where(and(eq(editDocuments.editId, input.editId), eq(editDocuments.kind, input.kind)));
    const [doc] = await tx
      .insert(editDocuments)
      .values({
        editId: input.editId,
        kind: input.kind,
        version: Number(last?.version ?? 0) + 1,
        data: input.data,
        schemaVersion: input.schemaVersion ?? 1,
        origin: input.origin,
        generationRunId: input.generationRunId ?? null,
      })
      .returning();
    if (!doc) throw new Error("No se pudo guardar el documento.");
    return doc;
  });
}

export type SavePlanOutcome =
  | { ok: true; doc: EditDocument }
  | { ok: false; reason: string; conflict: boolean };

/**
 * Saves the plan changed by hand in the editor as a new version (ADR 0037, E4), only while the
 * edit is in the editor and only on top of the version the operator was editing: if another tab
 * or the AI saved one in between, nothing is saved and `conflict` says so.
 */
export function saveEditPlanByHand(
  db: Executor,
  editId: string,
  baseVersion: number,
  data: Record<string, unknown>,
): Promise<SavePlanOutcome> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .select({ stage: edits.stage })
      .from(edits)
      .where(eq(edits.id, editId))
      .for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe.", conflict: false };
    if (edit.stage !== "editing") {
      return { ok: false, reason: "La edición ya no está en el editor.", conflict: true };
    }
    const [last] = await tx
      .select({ version: sql<number>`max(${editDocuments.version})` })
      .from(editDocuments)
      .where(and(eq(editDocuments.editId, editId), eq(editDocuments.kind, "plan")));
    const current = Number(last?.version ?? 0);
    if (current !== baseVersion) {
      return {
        ok: false,
        reason: `Mientras editabas se guardó la versión ${current}. Recargá la página para verla (tus cambios sin guardar se pierden).`,
        conflict: true,
      };
    }
    const [doc] = await tx
      .insert(editDocuments)
      .values({ editId, kind: "plan", version: current + 1, data, origin: "operator" })
      .returning();
    if (!doc) throw new Error("No se pudo guardar el plan.");
    return { ok: true, doc };
  });
}

/** One version of a document, or null. */
export async function getEditDocumentVersion(
  db: Executor,
  editId: string,
  kind: EditDocumentKind,
  version: number,
): Promise<EditDocument | null> {
  const [doc] = await db
    .select()
    .from(editDocuments)
    .where(
      and(
        eq(editDocuments.editId, editId),
        eq(editDocuments.kind, kind),
        eq(editDocuments.version, version),
      ),
    )
    .limit(1);
  return doc ?? null;
}

/** The current (highest) version of a document, or null if there is none yet. */
export async function getCurrentEditDocument(
  db: Executor,
  editId: string,
  kind: EditDocumentKind,
): Promise<EditDocument | null> {
  const [doc] = await db
    .select()
    .from(editDocuments)
    .where(and(eq(editDocuments.editId, editId), eq(editDocuments.kind, kind)))
    .orderBy(desc(editDocuments.version))
    .limit(1);
  return doc ?? null;
}

/**
 * The current cut of the last on-camera edits of a brand (or of none), the newest first, without
 * this one, the discarded ones and those with no cut yet (ADR 0052).
 */
export async function listRecentCameraPlans(
  db: Executor,
  edit: Pick<Edit, "id" | "brandId">,
  limit: number,
): Promise<unknown[]> {
  const hasPlan = db
    .select({ one: sql`1` })
    .from(editDocuments)
    .where(and(eq(editDocuments.editId, edits.id), eq(editDocuments.kind, "plan")));
  const recent = await db
    .select({ id: edits.id })
    .from(edits)
    .where(
      and(
        eq(edits.kind, "camera"),
        ne(edits.id, edit.id),
        ne(edits.stage, "archived"),
        edit.brandId ? eq(edits.brandId, edit.brandId) : isNull(edits.brandId),
        exists(hasPlan),
      ),
    )
    .orderBy(desc(edits.createdAt))
    .limit(limit);
  const plans = await Promise.all(recent.map(({ id }) => getCurrentEditDocument(db, id, "plan")));
  return plans.flatMap((plan) => (plan ? [plan.data] : []));
}

/** Every version of a document, oldest first. */
export function listEditDocumentVersions(
  db: Executor,
  editId: string,
  kind: EditDocumentKind,
): Promise<EditDocument[]> {
  return db
    .select()
    .from(editDocuments)
    .where(and(eq(editDocuments.editId, editId), eq(editDocuments.kind, kind)))
    .orderBy(asc(editDocuments.version));
}

// ───────────── «Guion para grabar» (ADR 0044) ─────────────

export type RequestScriptOutcome =
  | { ok: true; request: EditScriptRequest }
  | { ok: false; reason: string };

/**
 * Asks the AI for a script (a new one, or a change to the current one with `note`): only on camera,
 * before the recording is in, and one at a time. The caller queues the job with `request.at`.
 */
export function requestEditScript(
  db: Executor,
  editId: string,
  ask: { seconds: RecordingScriptSeconds; note: string | null; now: Date },
): Promise<RequestScriptOutcome> {
  return atomic(db, async (tx) => {
    const [edit] = await tx.select().from(edits).where(eq(edits.id, editId)).for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe." };
    if (edit.kind !== "camera")
      return { ok: false, reason: "El guion es para los videos a cámara." };
    if (edit.stage !== "uploading") {
      return { ok: false, reason: "El guion se escribe antes de subir la grabación." };
    }
    if (edit.scriptRequest?.status === "writing") {
      return { ok: false, reason: "La IA ya está escribiendo el guion." };
    }
    const request: EditScriptRequest = {
      status: "writing",
      at: ask.now.toISOString(),
      seconds: ask.seconds,
      note: ask.note,
    };
    await tx
      .update(edits)
      .set({ scriptRequest: request, updatedAt: ask.now })
      .where(eq(edits.id, editId));
    return { ok: true, request };
  });
}

/**
 * The worker's answer to a request: the new version of the script, or why it could not write it.
 * Only for the request it was asked for (`at`): an older job changes nothing (rule 8).
 */
export function finishEditScript(
  db: Executor,
  editId: string,
  at: string,
  outcome:
    | { ok: true; data: Record<string, unknown>; generationRunId: string | null }
    | { ok: false; message: string },
): Promise<boolean> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .select({ request: edits.scriptRequest })
      .from(edits)
      .where(eq(edits.id, editId))
      .for("update");
    const request = edit?.request;
    if (request?.status !== "writing" || request.at !== at) return false;
    if (!outcome.ok) {
      await tx
        .update(edits)
        .set({ scriptRequest: { ...request, status: "failed", message: outcome.message } })
        .where(eq(edits.id, editId));
      return true;
    }
    const [last] = await tx
      .select({ version: sql<number>`max(${editDocuments.version})` })
      .from(editDocuments)
      .where(and(eq(editDocuments.editId, editId), eq(editDocuments.kind, "script")));
    await tx.insert(editDocuments).values({
      editId,
      kind: "script",
      version: Number(last?.version ?? 0) + 1,
      data: outcome.data,
      origin: "office",
      generationRunId: outcome.generationRunId,
    });
    await tx.update(edits).set({ scriptRequest: null }).where(eq(edits.id, editId));
    return true;
  });
}

/** Forgets a failed request (the operator read why and closes it). */
export async function dismissEditScriptFailure(db: Executor, editId: string): Promise<void> {
  await db
    .update(edits)
    .set({ scriptRequest: null })
    .where(and(eq(edits.id, editId), sql`${edits.scriptRequest}->>'status' = 'failed'`));
}

/**
 * The script changed by hand (or an older version brought back) as a new version, only on top of
 * the version the operator was looking at and while the AI is not writing one.
 */
export function saveEditScriptByHand(
  db: Executor,
  editId: string,
  baseVersion: number,
  data: Record<string, unknown>,
): Promise<SavePlanOutcome> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .select({ stage: edits.stage, request: edits.scriptRequest })
      .from(edits)
      .where(eq(edits.id, editId))
      .for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe.", conflict: false };
    if (edit.stage !== "uploading") {
      return {
        ok: false,
        reason: "La grabación ya se subió: el guion no cambia más.",
        conflict: true,
      };
    }
    if (edit.request?.status === "writing") {
      return { ok: false, reason: "La IA está escribiendo un guion nuevo.", conflict: true };
    }
    const [last] = await tx
      .select({ version: sql<number>`max(${editDocuments.version})` })
      .from(editDocuments)
      .where(and(eq(editDocuments.editId, editId), eq(editDocuments.kind, "script")));
    const current = Number(last?.version ?? 0);
    if (current !== baseVersion) {
      return {
        ok: false,
        reason: `Mientras lo editabas se guardó la versión ${current}. Recargá la página para verla.`,
        conflict: true,
      };
    }
    const [doc] = await tx
      .insert(editDocuments)
      .values({ editId, kind: "script", version: current + 1, data, origin: "operator" })
      .returning();
    if (!doc) throw new Error("No se pudo guardar el guion.");
    return { ok: true, doc };
  });
}

// ───────────── the kit to publish (ADR 0045) ─────────────

export type AskPublish = { what: "text"; note: string | null } | { what: "cover"; second: number };
export type RequestPublishOutcome =
  | { ok: true; request: EditPublishRequest }
  | { ok: false; reason: string };

const lastPublishVersion = async (tx: Executor, editId: string): Promise<number> => {
  const [last] = await tx
    .select({ version: sql<number>`max(${editDocuments.version})` })
    .from(editDocuments)
    .where(and(eq(editDocuments.editId, editId), eq(editDocuments.kind, "publish")));
  return Number(last?.version ?? 0);
};

/**
 * Asks the worker for the text (the AI) or the cover (a still of the video with the title) of an
 * approved edit, one at a time. The caller queues the job with `request.at`.
 */
export function requestEditPublish(
  db: Executor,
  editId: string,
  ask: AskPublish,
  now: Date,
): Promise<RequestPublishOutcome> {
  return atomic(db, async (tx) => {
    const [edit] = await tx.select().from(edits).where(eq(edits.id, editId)).for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe." };
    if (edit.stage !== "approved") {
      return { ok: false, reason: "El paquete se arma con el video aprobado." };
    }
    if (edit.publishRequest?.status === "working") {
      return { ok: false, reason: "Ya se está haciendo un pedido: esperá a que termine." };
    }
    if (ask.what === "cover") {
      if (edit.originalsDeletedAt) {
        return { ok: false, reason: "El material ya se borró: la portada no se puede rehacer." };
      }
      if ((await lastPublishVersion(tx, editId)) === 0) {
        return { ok: false, reason: "Primero hace falta el título: va en la portada." };
      }
    }
    const request: EditPublishRequest = { ...ask, status: "working", at: now.toISOString() };
    await tx
      .update(edits)
      .set({ publishRequest: request, updatedAt: now })
      .where(eq(edits.id, editId));
    return { ok: true, request };
  });
}

/**
 * The worker's answer to a request: the kit's new version, or why it could not be made. Only for
 * the request it was asked for (`at`): an older job changes nothing (rule 8).
 */
export function finishEditPublish(
  db: Executor,
  editId: string,
  at: string,
  outcome:
    | { ok: true; data: Record<string, unknown>; generationRunId: string | null }
    | { ok: false; message: string },
): Promise<boolean> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .select({ request: edits.publishRequest })
      .from(edits)
      .where(eq(edits.id, editId))
      .for("update");
    const request = edit?.request;
    if (request?.status !== "working" || request.at !== at) return false;
    if (!outcome.ok) {
      await tx
        .update(edits)
        .set({ publishRequest: { ...request, status: "failed", message: outcome.message } })
        .where(eq(edits.id, editId));
      return true;
    }
    await tx.insert(editDocuments).values({
      editId,
      kind: "publish",
      version: (await lastPublishVersion(tx, editId)) + 1,
      data: outcome.data,
      origin: "office",
      generationRunId: outcome.generationRunId,
    });
    await tx.update(edits).set({ publishRequest: null }).where(eq(edits.id, editId));
    return true;
  });
}

/** Forgets a failed request (the operator read why and closes it). */
export async function dismissEditPublishFailure(db: Executor, editId: string): Promise<void> {
  await db
    .update(edits)
    .set({ publishRequest: null })
    .where(and(eq(edits.id, editId), sql`${edits.publishRequest}->>'status' = 'failed'`));
}

/**
 * The text changed by hand as a new version, only on top of the version the operator was looking
 * at and while nothing is being made. `data` gets the current document, to keep its cover.
 */
export function saveEditPublishByHand(
  db: Executor,
  editId: string,
  baseVersion: number,
  data: (current: unknown) => Record<string, unknown>,
): Promise<SavePlanOutcome> {
  return atomic(db, async (tx) => {
    const [edit] = await tx
      .select({ stage: edits.stage, request: edits.publishRequest })
      .from(edits)
      .where(eq(edits.id, editId))
      .for("update");
    if (!edit) return { ok: false, reason: "Esa edición no existe.", conflict: false };
    if (edit.stage !== "approved") {
      return { ok: false, reason: "El video ya no está aprobado.", conflict: true };
    }
    if (edit.request?.status === "working") {
      return { ok: false, reason: "Se está haciendo un pedido: esperá.", conflict: true };
    }
    const version = await lastPublishVersion(tx, editId);
    if (version !== baseVersion) {
      return {
        ok: false,
        reason: `Mientras lo editabas se guardó la versión ${version}. Recargá la página para verla.`,
        conflict: true,
      };
    }
    const [current] = await tx
      .select({ data: editDocuments.data })
      .from(editDocuments)
      .where(
        and(
          eq(editDocuments.editId, editId),
          eq(editDocuments.kind, "publish"),
          eq(editDocuments.version, version),
        ),
      );
    const [doc] = await tx
      .insert(editDocuments)
      .values({
        editId,
        kind: "publish",
        version: version + 1,
        data: data(current?.data),
        origin: "operator",
      })
      .returning();
    if (!doc) throw new Error("No se pudo guardar el texto.");
    return { ok: true, doc };
  });
}

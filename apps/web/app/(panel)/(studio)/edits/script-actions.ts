"use server";

// «Guion para grabar» (ADR 0044): the web only asks; the video-worker writes it (rule 5).
import { type EditScriptJob, isRecordingScriptSeconds, MAX_SCRIPT_NOTE_CHARS } from "@radev/core";
import {
  dismissEditScriptFailure,
  finishEditScript,
  requestEditScript,
  saveEditScriptByHand,
} from "@radev/db";
import { recordingScriptDocSchema } from "@radev/video";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { queueEditScript } from "@/lib/jobs";
import { requireOperator } from "@/lib/session";

export type ScriptActionState = { status: "idle" } | { status: "error"; message: string };

const editId = z.uuid();

/** «Escribir el guion» / «Pedir el cambio»: a new script, or a change of the current one. */
export async function writeScriptAction(
  _previous: ScriptActionState,
  form: FormData,
): Promise<ScriptActionState> {
  await requireOperator();
  const id = editId.safeParse(form.get("editId"));
  if (!id.success) return { status: "error", message: "Esa edición no existe." };
  const seconds = Number(form.get("seconds"));
  if (!isRecordingScriptSeconds(seconds)) {
    return { status: "error", message: "Elegí cuánto tiene que durar." };
  }
  const note = String(form.get("note") ?? "").trim();
  if (note.length > MAX_SCRIPT_NOTE_CHARS) {
    return {
      status: "error",
      message: `El pedido es largo: hasta ${MAX_SCRIPT_NOTE_CHARS} letras.`,
    };
  }
  const outcome = await requestEditScript(db, id.data, {
    seconds,
    note: note || null,
    now: new Date(),
  });
  if (!outcome.ok) return { status: "error", message: outcome.reason };
  const job: EditScriptJob = { editId: id.data, at: outcome.request.at };
  await queueEditScript(job).catch(async (cause) => {
    // Without the job nobody would write it: the request fails at once, to be asked again.
    console.error("edit script: not queued", cause);
    await finishEditScript(db, id.data, job.at, {
      ok: false,
      message: "No se pudo pedir el guion (la cola no respondió). Probá de nuevo.",
    });
  });
  revalidatePath(`/edits/${id.data}`);
  return { status: "idle" };
}

export type SaveScriptResult =
  | { ok: true; version: number }
  | { ok: false; message: string; conflict: boolean };

/** «Guardar»: the script changed by hand (or an older version brought back) as a new version. */
export async function saveScriptAction(input: {
  editId: string;
  baseVersion: number;
  script: unknown;
}): Promise<SaveScriptResult> {
  await requireOperator();
  const parsed = z
    .object({ editId, baseVersion: z.number().int().min(0) })
    .safeParse({ editId: input.editId, baseVersion: input.baseVersion });
  if (!parsed.success) return { ok: false, message: "Esa edición no existe.", conflict: false };
  const script = recordingScriptDocSchema.safeParse(input.script);
  if (!script.success) {
    return {
      ok: false,
      message: "Cada parte tiene que tener texto (y no más de 900 letras).",
      conflict: false,
    };
  }
  const outcome = await saveEditScriptByHand(db, parsed.data.editId, parsed.data.baseVersion, {
    ...script.data,
    request: null,
  });
  if (!outcome.ok) return { ok: false, message: outcome.reason, conflict: outcome.conflict };
  revalidatePath(`/edits/${parsed.data.editId}`);
  return { ok: true, version: outcome.doc.version };
}

/** Closes the message of a request that failed. */
export async function dismissScriptFailureAction(form: FormData): Promise<void> {
  await requireOperator();
  const id = editId.parse(form.get("editId"));
  await dismissEditScriptFailure(db, id);
  revalidatePath(`/edits/${id}`);
}

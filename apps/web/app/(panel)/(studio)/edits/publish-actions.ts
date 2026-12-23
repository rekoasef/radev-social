"use server";

// The kit to publish an approved edit (ADR 0045): the web only asks; the video-worker makes it
// (rule 5).
import { MAX_PUBLISH_NOTE_CHARS } from "@radev/core";
import {
  type AskPublish,
  dismissEditPublishFailure,
  finishEditPublish,
  getCurrentEditDocument,
  requestEditPublish,
  saveEditPublishByHand,
} from "@radev/db";
import { editRenderDocSchema, publishDocSchema, publishTextSchema } from "@radev/video";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { queueEditPublish } from "@/lib/jobs";
import { requireOperator } from "@/lib/session";

export type PublishResult = { ok: true } | { ok: false; message: string };

const editId = z.uuid();

async function ask(id: string, what: AskPublish): Promise<PublishResult> {
  const outcome = await requestEditPublish(db, id, what, new Date());
  if (!outcome.ok) return { ok: false, message: outcome.reason };
  const job = { editId: id, at: outcome.request.at };
  await queueEditPublish(job).catch(async (cause) => {
    // Without the job nobody would make it: the request fails at once, to be asked again.
    console.error("edit publish: not queued", cause);
    await finishEditPublish(db, id, job.at, {
      ok: false,
      message: "No se pudo hacer el pedido (la cola no respondió). Probá de nuevo.",
    });
  });
  revalidatePath(`/edits/${id}`);
  return { ok: true };
}

/** «Escribir el texto» / «Pedir el cambio». */
export async function writePublishTextAction(input: {
  editId: string;
  note: string;
}): Promise<PublishResult> {
  await requireOperator();
  const parsed = z
    .object({ editId, note: z.string().trim().max(MAX_PUBLISH_NOTE_CHARS) })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: `El pedido es largo: hasta ${MAX_PUBLISH_NOTE_CHARS} letras.` };
  }
  return ask(parsed.data.editId, { what: "text", note: parsed.data.note || null });
}

/** «Hacer la portada» with the moment of the video on screen. */
export async function drawCoverAction(input: {
  editId: string;
  second: number;
}): Promise<PublishResult> {
  await requireOperator();
  const parsed = z.object({ editId, second: z.number().min(0).max(600) }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Elegí un momento del video." };
  return ask(parsed.data.editId, { what: "cover", second: parsed.data.second });
}

export type SavePublishResult = { ok: true; version: number } | { ok: false; message: string };

/** «Guardar»: the text changed by hand; its cover stays. */
export async function savePublishTextAction(input: {
  editId: string;
  baseVersion: number;
  text: unknown;
}): Promise<SavePublishResult> {
  await requireOperator();
  const ids = z
    .object({ editId, baseVersion: z.number().int().min(1) })
    .safeParse({ editId: input.editId, baseVersion: input.baseVersion });
  if (!ids.success) return { ok: false, message: "Esa edición no existe." };
  const text = publishTextSchema.safeParse(input.text);
  if (!text.success) {
    return {
      ok: false,
      message:
        "Revisá el texto: el título no puede quedar vacío, y van hasta 6 hashtags de letras y números.",
    };
  }
  const render = editRenderDocSchema.safeParse(
    (await getCurrentEditDocument(db, ids.data.editId, "render"))?.data,
  );
  if (!render.success) return { ok: false, message: "No encontré el video exportado." };
  const outcome = await saveEditPublishByHand(
    db,
    ids.data.editId,
    ids.data.baseVersion,
    (current) =>
      publishDocSchema.parse({
        ...text.data,
        planVersion: render.data.planVersion,
        request: null,
        cover: publishDocSchema.safeParse(current).data?.cover ?? null,
      }),
  );
  if (!outcome.ok) return { ok: false, message: outcome.reason };
  revalidatePath(`/edits/${ids.data.editId}`);
  return { ok: true, version: outcome.doc.version };
}

/** Closes the message of a request that failed. */
export async function dismissPublishFailureAction(form: FormData): Promise<void> {
  await requireOperator();
  const id = editId.parse(form.get("editId"));
  await dismissEditPublishFailure(db, id);
  revalidatePath(`/edits/${id}`);
}

"use server";

import {
  CONTRIBUTION_MAX,
  checkRejectionNote,
  FORM_LABELS,
  VIDEO_FORMS,
  VIDEO_JOBS,
  VIDEO_STYLES,
  type VideoForm,
} from "@radev/core";
import {
  changeVideoStyle,
  decideScript,
  decideVideo,
  getVideo,
  saveOperatorScript,
  transitionVideo,
} from "@radev/db";
import { commonsTitle, editScene } from "@radev/video";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  type PinStatus,
  pinStatus,
  queuePinImage,
  queueVideoFrames,
  queueVideoOffice,
} from "@/lib/jobs";
import { requireOperator } from "@/lib/session";
import { type DecideDeps, type DeskEvent, decideAndQueue } from "@/lib/video-decide";
import { loadScriptDocuments } from "@/lib/video-documents";
import { combineRecordings, loadRecordings } from "@/lib/video-recording";

// The script desk. Every change carries the version of the script the operator was looking at, so a
// stale tab never writes over (or approves) something he has not seen.

export type DeskState =
  | { status: "idle" }
  | { status: "done" }
  | { status: "error"; messages: string[] };

const fail = (...messages: string[]): DeskState => ({ status: "error", messages });

const target = z.object({ videoId: z.uuid(), version: z.coerce.number().int().min(1) });

const sceneInput = target.extend({
  scene: z.coerce.number().int().min(1),
  narration: z.string().max(400).optional(),
  caption: z.string().max(100).optional(),
  image: z
    .string()
    .regex(/^i\d{2,3}$/)
    .optional(),
});

export async function editSceneAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  const input = sceneInput.safeParse(Object.fromEntries(form));
  if (!input.success) return fail("Revisá el texto: es demasiado largo o está vacío.");
  const { videoId, version, ...change } = input.data;
  const documents = await loadScriptDocuments(videoId);
  if (!documents) return fail("No encuentro el guion de este video.");

  const edited = editScene(
    documents.script,
    change,
    documents.images.candidates,
    documents.dossierText,
  );
  if (!edited.ok) return fail(...edited.errors);
  const saved = await saveOperatorScript(db, videoId, version, edited.script);
  if (!saved.ok) return fail(saved.reason);
  // The edited scene is drawn again by the video-worker; the desk shows the photo meanwhile.
  await queueVideoFrames(videoId).catch((cause) =>
    console.error("video: frames not queued", cause),
  );
  revalidatePath(`/videos/${videoId}`);
  return { status: "done" };
}

const decideDeps: DecideDeps = {
  decide: (videoId, version, { event, note, form, contribution }) =>
    event === "approveScript" || event === "rejectScript"
      ? decideScript(db, videoId, version, event, note, form, contribution)
      : decideVideo(db, videoId, version, event, note),
  queue: queueVideoOffice,
};

/** Applies the operator's answer and reloads the studio. */
async function answer(
  form: FormData,
  event: DeskEvent,
  note?: string,
  told?: VideoForm,
  contribution?: string,
): Promise<DeskState> {
  const input = target.safeParse(Object.fromEntries(form));
  if (!input.success) return fail("Ese video no existe.");
  const { videoId, version } = input.data;
  const outcome = await decideAndQueue(decideDeps, videoId, version, {
    event,
    note,
    form: told,
    contribution,
  });
  if (!outcome.ok) return fail(outcome.reason);
  revalidatePath("/videos", "layout");
  return { status: "done" };
}

/** A return needs its note. */
async function sendBack(form: FormData, event: DeskEvent): Promise<DeskState> {
  const note = checkRejectionNote(form.get("note")?.toString());
  return note.ok ? answer(form, event, note.note) : fail(note.reason);
}

export async function approveScriptAction(
  _previous: DeskState,
  form: FormData,
): Promise<DeskState> {
  await requireOperator();
  // A recording that is still being heard, or that does not read this script, blocks the approval.
  const input = target.safeParse(Object.fromEntries(form));
  const documents = input.success ? await loadScriptDocuments(input.data.videoId) : null;
  if (input.success && documents) {
    const recording = combineRecordings(await loadRecordings(input.data.videoId, documents.script));
    if (recording.state === "listening") return fail("Todavía estoy escuchando tu audio.");
    if (recording.state === "problem") return fail(recording.message);
  }
  return answer(form, "approveScript");
}

export async function rejectScriptAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  const told = z.union([z.literal(""), z.enum(VIDEO_FORMS)]).safeParse(form.get("form") ?? "");
  if (!told.success) return fail("Esa forma de contar no existe.");
  // The field is only sent when the operator changed «tu aporte».
  const opinion = z
    .string()
    .trim()
    .max(CONTRIBUTION_MAX)
    .optional()
    .safeParse(form.get("contribution") ?? undefined);
  if (!opinion.success) {
    return fail(`Tu aporte es muy largo (máximo ${CONTRIBUTION_MAX} caracteres).`);
  }
  const newForm = told.data || undefined;
  const contribution = opinion.data;
  if (!newForm && contribution === undefined) return sendBack(form, "rejectScript");
  // A new form or a new opinion is a reason on its own: the note is optional then.
  const reasons = [
    newForm && `Contalo como «${FORM_LABELS[newForm]}».`,
    contribution !== undefined && (contribution ? "Sumá mi aporte." : "Sacá mi aporte."),
  ].filter(Boolean);
  const written = form.get("note")?.toString().trim();
  const note = checkRejectionNote(written || reasons.join(" "));
  return note.ok
    ? answer(form, "rejectScript", note.note, newForm, contribution)
    : fail(note.reason);
}

export async function approveVideoAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  return answer(form, "approveVideo");
}

/** Back to the script desk to change an image or a text without the AI. */
export async function returnToScriptAction(
  _previous: DeskState,
  form: FormData,
): Promise<DeskState> {
  await requireOperator();
  const state = await answer(form, "returnToScriptDesk");
  // The style may have changed at the video desk (ADR 0040): its frames were never drawn.
  if (state.status === "done") {
    await queueVideoFrames(String(form.get("videoId"))).catch((cause) =>
      console.error("video: frames not queued", cause),
    );
  }
  return state;
}

/** Another editing style, at either desk (ADR 0040): draws the frames again, or the whole video. */
export async function changeStyleAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  const input = z
    .object({ videoId: z.uuid(), style: z.enum(VIDEO_STYLES) })
    .safeParse({ videoId: form.get("videoId"), style: form.get("style") });
  if (!input.success) return fail("Elegí un estilo.");
  const { videoId, style } = input.data;
  const outcome = await changeVideoStyle(db, videoId, style);
  if (!outcome.ok) return fail(outcome.reason);
  // A lost send is not a lost video: the worker's sweep queues the render again, and the script
  // desk has «Dibujar los cuadros».
  await (outcome.stage === "rendering"
    ? queueVideoOffice(videoId, "rendering")
    : queueVideoFrames(videoId)
  ).catch((cause) => console.error("video: style change not queued", cause));
  revalidatePath("/videos", "layout");
  return { status: "done" };
}

const RETURN_TO = {
  render: "rejectVideoToRender",
  voice: "rejectVideoToVoice",
  script: "rejectVideoToScript",
} as const;

export async function rejectVideoAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  const to = z.enum(["render", "voice", "script"]).safeParse(form.get("to"));
  return to.success ? sendBack(form, RETURN_TO[to.data]) : fail("Elegí a qué oficina vuelve.");
}

/** An approved video goes back to the desk: the download closes until it is approved again. */
export async function reopenVideoAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  const id = z.uuid().safeParse(form.get("videoId"));
  if (!id.success) return fail("Ese video no existe.");
  const outcome = await transitionVideo(db, id.data, "reopen");
  if (!outcome.ok) return fail(outcome.reason);
  revalidatePath("/videos", "layout");
  return { status: "done" };
}

export async function pinImageAction(input: {
  videoId: string;
  name: string;
}): Promise<{ ok: true; jobId: string } | { ok: false; message: string }> {
  await requireOperator();
  const id = z.uuid().safeParse(input.videoId);
  const title = commonsTitle(z.string().max(600).catch("").parse(input.name));
  if (!title) {
    return {
      ok: false,
      message: "Pegá la dirección del archivo en Commons, o su nombre con extensión (.jpg, .png).",
    };
  }
  const video = id.success ? await getVideo(db, id.data) : null;
  if (video?.stage !== "script_review") {
    return { ok: false, message: "El video ya no está esperando tu aprobación del guion." };
  }
  const jobId = await queuePinImage(video.id, title);
  return jobId ? { ok: true, jobId } : { ok: false, message: "No se pudo encolar el pedido." };
}

export async function pinStatusAction(videoId: string, jobId: string): Promise<PinStatus> {
  await requireOperator();
  const ids = z.tuple([z.uuid(), z.uuid()]).safeParse([videoId, jobId]);
  if (!ids.success) return { state: "done", result: { ok: false, message: "Pedido inválido." } };
  const status = await pinStatus(...ids.data);
  if (status.state === "done" && status.result.ok) revalidatePath(`/videos/${videoId}`);
  return status;
}

/** How an image made with AI is going (ADR 0036): uploaded by the route, added by the worker. */
export async function recreationStatusAction(videoId: string, jobId: string): Promise<PinStatus> {
  await requireOperator();
  const ids = z.tuple([z.uuid(), z.uuid()]).safeParse([videoId, jobId]);
  if (!ids.success) return { state: "done", result: { ok: false, message: "Pedido inválido." } };
  const status = await pinStatus(...ids.data, VIDEO_JOBS.recreation);
  if (status.state === "done" && status.result.ok) revalidatePath(`/videos/${videoId}`);
  return status;
}

/** "Dibujar los cuadros": for a script whose frames were never drawn (or got lost). */
export async function drawFramesAction(_previous: DeskState, form: FormData): Promise<DeskState> {
  await requireOperator();
  const id = z.uuid().safeParse(form.get("videoId"));
  if (!id.success) return fail("Ese video no existe.");
  const video = await getVideo(db, id.data);
  if (video?.stage !== "script_review") return fail("El video ya no está en tu escritorio.");
  await queueVideoFrames(id.data);
  revalidatePath(`/videos/${id.data}`);
  return { status: "done" };
}

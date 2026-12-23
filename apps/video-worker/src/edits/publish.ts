// «Paquete para publicar» (ADR 0045), once an edit is approved: the AI writes the title, description
// and hashtags from what the finished video says, or Remotion draws the cover (a still of the video
// without captions or signs, with the title). One request at a time (edits.publish_request): a job
// of an older one does nothing (rule 8).
import type { EditPublishJob } from "@radev/core";
import type { Edit, EditAsset } from "@radev/db";
import type { BrandVideoStyle } from "@radev/slides";
import {
  type CoverProps,
  cameraPlanDocSchema,
  cameraSpoken,
  cameraVideoProps,
  checkPublishText,
  EDIT_KEPT_FOLDER,
  editPlanDocSchema,
  editRenderDocSchema,
  editTranscriptDocSchema,
  editVideoProps,
  editVoiceTake,
  normalizeEditPlan,
  type PublishDoc,
  publishAnswerSchema,
  publishCorrection,
  publishDocSchema,
  publishFullText,
  publishKnownFigures,
  publishPrompt,
  publishRules,
  sameRecordings,
  takesSpoken,
} from "@radev/video";
import type { EditAi } from "../ai";
import type { Logger } from "../logger";
import { aiMessage } from "./plan";

export type PublishEditDeps = {
  getEdit(id: string): Promise<Edit | null>;
  /** The newest document of a kind, unvalidated, or null. */
  currentDocument(
    editId: string,
    kind: "plan" | "transcript" | "voice" | "render" | "publish",
  ): Promise<{ version: number; data: unknown } | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  /** The brand's documents (voice, prices, cases), or null. */
  brandNotes(brandId: string): Promise<string | null>;
  /** Its prices and cases: where its numbers come from (rule 9). */
  brandData(brandId: string): Promise<string | null>;
  brand(brandId: string): Promise<BrandVideoStyle | null>;
  ai: EditAi;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
  absolute(path: string): string;
  /** Remotion, one still; waits for its turn with the renders. */
  draw(props: CoverProps, second: number, publicDir: string, outFile: string): Promise<void>;
  /** Saves the new version, or why it failed, only if the request is still this one. */
  finish(
    editId: string,
    at: string,
    outcome:
      | { ok: true; data: Record<string, unknown>; generationRunId: string | null }
      | { ok: false; message: string },
  ): Promise<boolean>;
  log: Logger;
};

export type PublishOutcome = "written" | "drawn" | "failed" | "skipped";

const AI_TIMEOUT_MS = 5 * 60_000;

/** Why it could not be done, in words for the operator. */
class Refused extends Error {}

export async function publishEdit(
  deps: PublishEditDeps,
  job: EditPublishJob,
): Promise<PublishOutcome> {
  const edit = await deps.getEdit(job.editId);
  const request = edit?.publishRequest;
  if (!edit || request?.status !== "working" || request.at !== job.at) return "skipped";
  try {
    if (edit.stage !== "approved") throw new Refused("El video ya no está aprobado.");
    const current = publishDocSchema.safeParse(
      (await deps.currentDocument(edit.id, "publish"))?.data,
    );
    const kit = current.success ? current.data : null;
    if (request.what === "text") {
      await writeText(deps, edit, request, kit);
      return "written";
    }
    await drawCover(deps, edit, request, kit);
    return "drawn";
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    deps.log.warn("publish kit not made", { what: request.what, message: error.message });
    await deps.finish(edit.id, request.at, { ok: false, message: error.message });
    return "failed";
  }
}

/** The approved cut, read as its kind. */
async function readCut(deps: PublishEditDeps, edit: Edit) {
  const doc = await deps.currentDocument(edit.id, "plan");
  const unreadable = () => new Refused("No se pudo leer el corte del video.");
  if (!doc) throw unreadable();
  if (edit.kind === "camera") {
    const plan = cameraPlanDocSchema.safeParse(doc.data);
    const transcript = editTranscriptDocSchema.safeParse(
      (await deps.currentDocument(edit.id, "transcript"))?.data,
    );
    if (!plan.success || !transcript.success || !sameRecordings(plan.data, transcript.data)) {
      throw unreadable();
    }
    return {
      kind: "camera" as const,
      version: doc.version,
      plan: plan.data,
      transcript: transcript.data,
    };
  }
  const plan = editPlanDocSchema.safeParse(doc.data);
  if (!plan.success) throw unreadable();
  return {
    kind: "takes" as const,
    version: doc.version,
    plan: normalizeEditPlan(plan.data, edit.format),
    voice: (await deps.currentDocument(edit.id, "voice"))?.data ?? null,
  };
}

async function writeText(
  deps: PublishEditDeps,
  edit: Edit,
  request: { at: string; note: string | null },
  kit: PublishDoc | null,
): Promise<void> {
  const cut = await readCut(deps, edit);
  const said =
    cut.kind === "camera"
      ? cameraSpoken(cut.plan, cut.transcript)
      : takesSpoken(cut.plan, edit.format, editVoiceTake(cut.voice));
  const notes = edit.brandId ? await deps.brandNotes(edit.brandId) : null;
  const data = edit.brandId ? await deps.brandData(edit.brandId) : null;
  const known = publishKnownFigures([said, edit.brief, edit.facts, data]);
  const changing = kit !== null && request.note !== null;
  const files: Record<string, string> = {
    "CLAUDE.md": publishRules(),
    "video.txt": said || "(no se dice ni se lee nada: guiate por el pedido)",
    "pedido.txt": edit.brief,
    "datos.txt": edit.facts.trim() || "(el cliente no cargó datos)",
    ...(notes ? { "marca.md": notes } : {}),
    ...(changing ? { "texto-actual.txt": publishFullText(kit) } : {}),
  };
  const prompt = publishPrompt({ note: request.note, hasCurrent: changing });
  const ask = async (text: string) => {
    const answer = await deps.ai.run(edit, {
      task: "edit.publish",
      guides: "package",
      prompt: text,
      files,
      schema: publishAnswerSchema,
      effort: "low",
      maxTurns: 2,
      timeoutMs: AI_TIMEOUT_MS,
    });
    if (!answer.ok) throw new Refused(aiMessage(answer.error, "un texto"));
    return answer;
  };

  let answer = await ask(prompt);
  let problems = checkPublishText(answer.data, known);
  if (problems.length > 0) {
    deps.log.info("publish text corrected", { problems });
    await deps.ai.reject(answer.runId, problems);
    answer = await ask(prompt + publishCorrection(problems));
    problems = checkPublishText(answer.data, known);
    if (problems.length > 0) {
      await deps.ai.reject(answer.runId, problems);
      throw new Refused(
        `La IA escribió un texto con problemas y no los corrigió:\n${problems.map((p) => `- ${p}`).join("\n")}`,
      );
    }
  }
  const doc: PublishDoc = publishDocSchema.parse({
    ...answer.data,
    planVersion: cut.version,
    request: request.note,
    cover: kit?.cover ?? null,
  });
  await deps.finish(edit.id, request.at, { ok: true, data: doc, generationRunId: answer.runId });
}

async function drawCover(
  deps: PublishEditDeps,
  edit: Edit,
  request: { at: string; second: number },
  kit: PublishDoc | null,
): Promise<void> {
  if (!kit) throw new Refused("Primero hace falta el título: va en la portada.");
  const gone = () =>
    new Refused("El material del video ya no está: la portada no se puede hacer de nuevo.");
  if (edit.originalsDeletedAt) throw gone();
  const cut = await readCut(deps, edit);
  // The second was picked on the exported video: it has to be this cut's.
  const render = editRenderDocSchema.safeParse(
    (await deps.currentDocument(edit.id, "render"))?.data,
  );
  if (!render.success || render.data.planVersion !== cut.version) {
    throw new Refused("El corte cambió después de exportar: exportá el video de nuevo.");
  }

  const assets = await deps.listAssets(edit.id);
  const style = edit.brandId ? await deps.brand(edit.brandId) : null;
  const shared = {
    edit,
    assets,
    brand: { accent: style?.accent ?? null, font: style?.font ?? null },
    brandLogo: null,
    copies: "render",
    base: "",
  } as const;
  let video: CoverProps["video"];
  let sources: string[];
  if (cut.kind === "camera") {
    const props = cameraVideoProps({ ...shared, plan: cut.plan, transcript: cut.transcript });
    if (!props) throw gone();
    video = { kind: "camera", props };
    sources = [
      ...props.pieces.map((piece) => props.people[piece.person]?.src ?? ""),
      ...props.covers.map((cover) => cover.src),
    ];
  } else {
    const props = editVideoProps({ ...shared, plan: cut.plan, voice: null, bed: null });
    video = { kind: "edit", props };
    sources = cut.plan.scenes.map((scene) => props.assets[scene.asset]?.src ?? "");
  }
  const folder = `edits/${edit.id}`;
  for (const src of new Set(sources)) {
    if (!src || !(await deps.exists(`${folder}/${src}`))) throw gone();
  }

  // Inside the folder that is kept, with its own name: the browser does not show an older one.
  const file = `${EDIT_KEPT_FOLDER}/portada-${Date.parse(request.at).toString(36)}.jpg`;
  await deps.draw(
    { video, title: kit.title },
    request.second,
    deps.absolute(folder),
    deps.absolute(`${folder}/${file}`),
  );
  const saved = await deps.finish(edit.id, request.at, {
    ok: true,
    data: publishDocSchema.parse({
      ...kit,
      cover: { file, second: request.second, title: kit.title, planVersion: cut.version },
    }),
    generationRunId: null,
  });
  // The one it replaces goes; if the request was no longer this one, the one just made.
  const unused = saved ? kit.cover?.file : file;
  if (unused) await deps.remove(`${folder}/${unused}`);
  deps.log.info("cover drawn", { second: request.second });
}

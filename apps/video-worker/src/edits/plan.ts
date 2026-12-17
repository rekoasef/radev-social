import { posix } from "node:path";
import type { AIError, TaskImage } from "@radev/ai";
import { canRunEditJob, type EditFailure, type EditPlanJob, isSceneAssetKind } from "@radev/core";
import {
  type Edit,
  type EditAsset,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import {
  checkEditCheckAnswer,
  checkEditPlan,
  checkFrameArgs,
  checkFrameTimes,
  EDIT_CHECK_RULES,
  type EditCheckDoc,
  type EditPlan,
  type EditPlanContext,
  editCheckAnswerSchema,
  editCheckDocSchema,
  editCheckPlanJson,
  editMaterialJson,
  editPlanCorrection,
  editPlanDocSchema,
  editPlanPrompt,
  editPlanRules,
  editPlanSchema,
  pickPlanFrames,
  proxyPath,
  sceneFraming,
} from "@radev/video";
import type { EditAi } from "../ai";
import type { Logger } from "../logger";
import { firstColor } from "./camera";

// `edit.plan` (ADR 0037): the AI looks at the frames of the material and proposes the cut; the code
// checks it (spans inside their takes, length, voice, numbers only from the operator) and gives it
// back once if it fails. Then another pass looks at the exact frames of every scene against what it
// says, and only marks its doubts: the operator decides. The plan and the check are saved together
// and the edit moves on to the editor.

export type PlanEditDeps = {
  getEdit(id: string): Promise<Edit | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  /** The current plan document (null on the first cut). */
  currentPlan(editId: string): Promise<{ version: number; data: unknown } | null>;
  /** How the brand speaks (its CLAUDE.md), or null. */
  brandNotes(brandId: string): Promise<string | null>;
  /** The color the brand's new edits start with (ADR 0043, K3), unvalidated, or null. */
  brandColor(brandId: string): Promise<unknown>;
  ai: EditAi;
  /** Saves the documents and moves the edit on to the editor, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  /** Absolute path of a file of MEDIA_DIR (throws on a path that is not ours). */
  absolute(relativePath: string): string;
  readFile(absolutePath: string): Promise<Uint8Array>;
  ffmpeg(args: readonly string[]): Promise<unknown>;
  /** A scratch folder for the check's frames, removed after. */
  tempDir(): Promise<{ path: string; remove(): Promise<void> }>;
  now(): Date;
  log: Logger;
};

export type PlanOutcome = "skipped" | "planned" | "failed";

/** The frames the AI looks at to plan, at most (147 with the house's six takes). */
export const MAX_PLAN_FRAMES = 160;
const AI_TIMEOUT_MS = 8 * 60_000;

export async function planEdit(deps: PlanEditDeps, job: EditPlanJob): Promise<PlanOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "planning") return "skipped";

  const assets = (await deps.listAssets(edit.id)).filter((a) => a.preparedAt && !a.problem);
  const shown = assets.filter((a) => isSceneAssetKind(a.kind));
  if (shown.length === 0) {
    return failed(deps, edit, "No hay ningún video ni foto para armar el corte.", false);
  }
  const previous = await deps.currentPlan(edit.id);
  const current = editPlanDocSchema.safeParse(previous?.data);
  const revision = current.success ? { note: edit.note } : null;

  const images = await planImages(deps, shown);
  const music = assets.find((a) => a.kind === "music");
  const voice = assets.find((a) => a.kind === "voice");
  const notes = edit.brandId ? await deps.brandNotes(edit.brandId) : null;
  const files: Record<string, string> = {
    "CLAUDE.md": editPlanRules({
      format: edit.format,
      voice: edit.voiceSource,
      voiceSeconds: voice?.seconds ?? null,
      hasLogo: assets.some((a) => a.kind === "logo"),
      music: music?.ref ?? null,
      hasBrand: notes !== null,
    }),
    "pedido.txt": edit.brief,
    "datos.txt": edit.facts.trim() || "(el cliente no cargó datos)",
    "material.json": editMaterialJson(assets),
    ...(notes ? { "marca.md": notes } : {}),
  };
  if (current.success) {
    // The color is the operator's (K1), not the AI's: it does not see it.
    const { request: _request, color: _color, ...plan } = current.data;
    files["plan-actual.json"] = JSON.stringify(plan, null, 1);
  }
  const context: EditPlanContext = {
    assets: assets.map(({ ref, kind, seconds }) => ({ ref, kind, seconds })),
    brief: edit.brief,
    facts: edit.facts,
    voice: edit.voiceSource,
  };
  const prompt = editPlanPrompt(revision);
  const ask = (text: string) =>
    deps.ai.run(edit, {
      task: "edit.plan",
      guides: "takes",
      prompt: text,
      files,
      schema: editPlanSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: AI_TIMEOUT_MS,
    });

  let answer = await ask(prompt);
  if (!answer.ok) return failed(deps, edit, aiMessage(answer.error), true);
  let problems = checkEditPlan(answer.data, context);
  if (problems.length > 0) {
    deps.log.info("plan corrected", { problems });
    await deps.ai.reject(answer.runId, problems);
    answer = await ask(prompt + editPlanCorrection(answer.data, problems));
    if (!answer.ok) return failed(deps, edit, aiMessage(answer.error), true);
    problems = checkEditPlan(answer.data, context);
    if (problems.length > 0) {
      await deps.ai.reject(answer.runId, problems);
      const list = problems
        .slice(0, 3)
        .map((p) => `- ${p}`)
        .join("\n");
      return failed(
        deps,
        edit,
        `La IA armó un corte con problemas y no los corrigió:\n${list}`,
        true,
      );
    }
  }

  const plan = answer.data;
  // The color is the operator's (ADR 0043): a new cut keeps it; the first one starts with the
  // brand's.
  const color = previous
    ? current.success
      ? current.data.color
      : undefined
    : await firstColor(deps, edit.brandId);
  const planDoc = editPlanDocSchema.parse({
    ...plan,
    request: edit.note,
    ...(color ? { color } : {}),
  });
  const check = await checkPlan(deps, edit, plan, assets, (previous?.version ?? 0) + 1);
  const documents: EditDocumentOut[] = [
    { kind: "plan", data: planDoc, origin: "office", generationRunId: answer.runId },
    ...(check
      ? [
          {
            kind: "check" as const,
            data: check.doc,
            origin: "office" as const,
            generationRunId: check.runId,
          },
        ]
      : []),
  ];
  const outcome = await deps.complete(edit.id, documents);
  deps.log.info("edit planned", {
    scenes: plan.scenes.length,
    doubts: check ? check.doc.scenes.filter((s) => !s.ok).length : null,
  });
  return outcome.ok ? "planned" : "skipped";
}

/** The frames of every take and photo, spread evenly when there are too many. */
async function planImages(deps: PlanEditDeps, shown: readonly EditAsset[]): Promise<TaskImage[]> {
  const kinds = new Map(shown.map((a) => [a.ref, a.kind]));
  const picked = pickPlanFrames(
    shown.map((a) => ({ ref: a.ref, frames: a.frames ?? [] })),
    MAX_PLAN_FRAMES,
  );
  const images: TaskImage[] = [];
  for (const { ref, frames } of picked) {
    const photo = kinds.get(ref) === "photo";
    for (const frame of frames) {
      const at = frame.at.toFixed(1);
      images.push({
        id: photo ? ref : `${ref}@${at}`,
        note: photo ? `${ref}, foto` : `${ref}, segundo ${at}`,
        mime: "image/jpeg",
        data: await deps.readFile(deps.absolute(frame.file)),
      });
    }
  }
  return images;
}

/**
 * The check: the frames of each scene's exact span, as the viewer sees them, against its texts.
 * Null when it could not run (the plan is kept anyway: the operator sees that it was not checked).
 */
async function checkPlan(
  deps: PlanEditDeps,
  edit: Edit,
  plan: EditPlan,
  assets: readonly EditAsset[],
  planVersion: number,
): Promise<{ doc: EditCheckDoc; runId: string } | null> {
  const byRef = new Map(assets.map((a) => [a.ref, a]));
  const scratch = await deps.tempDir();
  try {
    const images: TaskImage[] = [];
    for (const [i, scene] of plan.scenes.entries()) {
      const asset = byRef.get(scene.asset);
      if (!asset?.preparedFile) continue;
      const input =
        asset.kind === "video"
          ? deps.absolute(`edits/${edit.id}/${proxyPath(asset.ref)}`)
          : deps.absolute(asset.preparedFile);
      const framing = sceneFraming(edit.format, scene, asset.width ?? 0, asset.height ?? 0);
      for (const [k, at] of checkFrameTimes(scene, asset.kind).entries()) {
        const out = posix.join(scratch.path, `${i + 1}-${k + 1}.jpg`);
        await deps.ffmpeg(checkFrameArgs(input, at, out, edit.format, framing, scene.position));
        images.push({
          id: `escena ${i + 1}, cuadro ${k + 1}`,
          note: asset.kind === "video" ? `segundo ${at.toFixed(1)} de ${asset.ref}` : "foto",
          mime: "image/jpeg",
          data: await deps.readFile(out),
        });
      }
    }
    const answer = await deps.ai.run(edit, {
      task: "edit.check",
      prompt:
        "Controlá cada escena de `plan.json` contra sus cuadros. Devolvé solo el objeto que pide el schema.",
      files: { "CLAUDE.md": EDIT_CHECK_RULES, "plan.json": editCheckPlanJson(plan) },
      schema: editCheckAnswerSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: AI_TIMEOUT_MS,
    });
    if (!answer.ok) {
      deps.log.warn("check not done", { error: answer.error.message });
      return null;
    }
    const problems = checkEditCheckAnswer(answer.data, plan.scenes.length);
    if (problems.length > 0) {
      await deps.ai.reject(answer.runId, problems);
      deps.log.warn("check refused", { problems });
      return null;
    }
    return { doc: editCheckDocSchema.parse({ ...answer.data, planVersion }), runId: answer.runId };
  } catch (error) {
    deps.log.warn("check not done", { error: error instanceof Error ? error.message : error });
    return null;
  } finally {
    await scratch.remove();
  }
}

export function aiMessage(error: AIError, what = "un corte"): string {
  if (error.kind === "rate_limited") {
    return "Se terminó el uso de Claude por ahora. Probá de nuevo en un rato.";
  }
  if (error.kind === "validation") {
    return `La IA no devolvió ${what} con el formato pedido. Probá de nuevo.`;
  }
  return `La IA no respondió: ${error.message} Probá de nuevo.`;
}

async function failed(
  deps: PlanEditDeps,
  edit: Edit,
  message: string,
  retryable: boolean,
): Promise<PlanOutcome> {
  deps.log.warn("edit not planned", { message });
  await deps.fail(edit.id, { stage: "planning", message, retryable, at: deps.now() });
  return "failed";
}

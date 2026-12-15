import type { TaskImage } from "@radev/ai";
import { canRunEditJob, type EditFailure, type EditPlanJob, isSceneAssetKind } from "@radev/core";
import {
  type Edit,
  type EditAsset,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import {
  CAMERA_CATALOG_RULES,
  type CameraCatalog,
  type CameraClip,
  type CameraPlanDoc,
  cameraCatalogAnswerSchema,
  cameraCatalogJson,
  cameraCatalogPrompt,
  cameraCatalogSchema,
  cameraClipsJson,
  cameraPlanAnswerSchema,
  cameraPlanCorrection,
  cameraPlanDoc,
  cameraPlanDocSchema,
  cameraPlanJson,
  cameraPlanPrompt,
  cameraPlanRules,
  cameraTranscriptText,
  checkCameraPlan,
  checkCameraTexts,
  editTranscriptDocSchema,
  mergeCatalog,
  pickPlanFrames,
  uncataloguedClips,
  withoutBadParts,
} from "@radev/video";
import type { EditAi } from "../ai";
import type { Logger } from "../logger";
import { aiMessage, MAX_PLAN_FRAMES, type PlanOutcome } from "./plan";

// `edit.plan` of an on-camera video (ADR 0037, C2). Two requests: what each filler take shows, kept
// in its own document so every take is looked at once; and the cut, with word numbers of the
// transcript. The code checks the cut and gives it back once. If after that only a take is wrong, it
// goes out and the talk stays.

export type PlanCameraDeps = {
  getEdit(id: string): Promise<Edit | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  currentDocument(
    editId: string,
    kind: "transcript" | "catalog" | "plan",
  ): Promise<{ data: unknown } | null>;
  /** Saves the catalog by itself: a cut that fails later does not look at the takes again. */
  saveDocument(editId: string, document: EditDocumentOut): Promise<unknown>;
  ai: EditAi;
  /** Saves the documents and moves the edit on to the editor, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  absolute(relativePath: string): string;
  readFile(absolutePath: string): Promise<Uint8Array>;
  now(): Date;
  log: Logger;
};

const AI_TIMEOUT_MS = 8 * 60_000;

export async function planCameraEdit(deps: PlanCameraDeps, job: EditPlanJob): Promise<PlanOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "planning") return "skipped";

  const failed = async (message: string, retryable: boolean): Promise<PlanOutcome> => {
    deps.log.warn("camera edit not planned", { message });
    await deps.fail(edit.id, { stage: "planning", message, retryable, at: deps.now() });
    return "failed";
  };

  const assets = (await deps.listAssets(edit.id)).filter((a) => a.preparedAt && !a.problem);
  const recording = assets.find((a) => a.recording);
  const [transcriptDoc, catalogDoc, planDoc] = await Promise.all([
    deps.currentDocument(edit.id, "transcript"),
    deps.currentDocument(edit.id, "catalog"),
    deps.currentDocument(edit.id, "plan"),
  ]);
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  if (!recording || !transcript.success || transcript.data.assetId !== recording.id) {
    return failed("No está la transcripción de la grabación: volvé a subirla.", false);
  }

  const filler = assets.filter((a) => !a.recording && isSceneAssetKind(a.kind));
  const clips: CameraClip[] = filler.map((a) => ({
    assetId: a.id,
    ref: a.ref,
    seconds: a.kind === "video" ? a.seconds : null,
  }));
  const savedCatalog = cameraCatalogSchema.safeParse(catalogDoc?.data);
  const before = savedCatalog.success ? savedCatalog.data : null;
  const pending = uncataloguedClips(before, clips);
  let catalog: CameraCatalog = mergeCatalog(before, clips, { moments: [] });
  if (pending.length > 0) {
    const images = await frames(
      deps,
      filler.filter((a) => pending.some((c) => c.assetId === a.id)),
    );
    const answer = await deps.ai.run(edit, {
      task: "edit.plan",
      prompt: cameraCatalogPrompt,
      files: { "CLAUDE.md": CAMERA_CATALOG_RULES, "tomas.json": cameraClipsJson(pending) },
      schema: cameraCatalogAnswerSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: AI_TIMEOUT_MS,
    });
    if (!answer.ok) return failed(aiMessage(answer.error), true);
    catalog = mergeCatalog(before, clips, answer.data);
    await deps.saveDocument(edit.id, {
      kind: "catalog",
      data: cameraCatalogSchema.parse(catalog),
      origin: "office",
      generationRunId: answer.runId,
    });
    deps.log.info("takes catalogued", {
      takes: pending.length,
      frames: images.length,
      moments: catalog.moments.length,
    });
  }

  // A cut of another recording has other words: its numbers mean nothing here.
  const previous = cameraPlanDocSchema.safeParse(planDoc?.data);
  const current = previous.success && previous.data.assetId === recording.id ? previous.data : null;
  const hasCatalog = catalog.moments.length > 0;
  const files: Record<string, string> = {
    "CLAUDE.md": cameraPlanRules({ hasCatalog }),
    "pedido.txt": edit.brief,
    "datos.txt": edit.facts.trim() || "(el cliente no cargó datos)",
    "transcripcion.txt": cameraTranscriptText(transcript.data),
    ...(hasCatalog ? { "catalogo.json": cameraCatalogJson(catalog) } : {}),
    ...(current ? { "plan-actual.json": cameraPlanJson(current, catalog) } : {}),
  };
  // To know when not to cover the person (they are showing something).
  const images = hasCatalog ? await frames(deps, [recording]) : [];
  const ask = (prompt: string) =>
    deps.ai.run(edit, {
      task: "edit.plan",
      prompt,
      files,
      schema: cameraPlanAnswerSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: AI_TIMEOUT_MS,
    });
  const prompt = cameraPlanPrompt({ hasPlan: current !== null, note: edit.note });
  const meta = { assetId: recording.id, request: edit.note };

  let answer = await ask(prompt);
  if (!answer.ok) return failed(aiMessage(answer.error), true);
  // The talk and the takes, and the texts over the video (a number nobody said is refused here).
  const check = (cut: CameraPlanDoc) => [
    ...checkCameraPlan(cut, transcript.data, catalog),
    ...checkCameraTexts(cut, transcript.data),
  ];
  let plan = cameraPlanDoc(answer.data, transcript.data, catalog, meta);
  let problems = check(plan);
  if (problems.length > 0) {
    const messages = problems.map((p) => p.message);
    deps.log.info("camera plan corrected", { problems: messages });
    await deps.ai.reject(answer.runId, messages);
    answer = await ask(prompt + cameraPlanCorrection(answer.data, messages));
    if (!answer.ok) return failed(aiMessage(answer.error), true);
    plan = cameraPlanDoc(answer.data, transcript.data, catalog, meta);
    problems = check(plan);
    if (problems.length > 0) {
      const left = problems.map((p) => p.message);
      await deps.ai.reject(answer.runId, left);
      const kept = withoutBadParts(plan, problems);
      if (!kept) {
        const list = left.slice(0, 3).map((p) => `- ${p}`);
        return failed(
          `La IA armó un corte con problemas y no los corrigió:\n${list.join("\n")}`,
          true,
        );
      }
      deps.log.warn("parts left out", { problems: left });
      plan = kept;
    }
  }

  const outcome = await deps.complete(edit.id, [
    {
      kind: "plan",
      data: cameraPlanDocSchema.parse(plan),
      origin: "office",
      generationRunId: answer.runId,
    },
  ]);
  deps.log.info("camera edit planned", {
    pieces: plan.pieces.length,
    covers: plan.covers.length,
    signs: plan.signs?.length ?? 0,
    doubts: plan.doubts.length,
  });
  return outcome.ok ? "planned" : "skipped";
}

/** The kept frames of some files, with their second, spread evenly when there are too many. */
async function frames(
  deps: Pick<PlanCameraDeps, "absolute" | "readFile">,
  assets: readonly EditAsset[],
): Promise<TaskImage[]> {
  const picked = pickPlanFrames(
    assets.map((a) => ({ ref: a.ref, frames: a.frames ?? [] })),
    MAX_PLAN_FRAMES,
  );
  const images: TaskImage[] = [];
  for (const { ref, frames: shots } of picked) {
    const asset = assets.find((a) => a.ref === ref);
    for (const shot of shots) {
      const at = shot.at.toFixed(1);
      const name = asset?.recording ? "grabación" : ref;
      images.push({
        id: `${asset?.recording ? "grabacion" : ref}@${at}`,
        note: asset?.kind === "photo" ? `${ref}, foto` : `${name}, segundo ${at}`,
        mime: "image/jpeg",
        data: await deps.readFile(deps.absolute(shot.file)),
      });
    }
  }
  return images;
}

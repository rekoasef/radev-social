import { canRunEditJob, type EditFailure, type EditRenderJob } from "@radev/core";
import {
  type Edit,
  type EditAsset,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import type { BrandVideoStyle } from "@radev/slides";
import {
  checkEditPlan,
  checkEditRender,
  checkEditVoice,
  EDIT_MUSIC_BED,
  EDIT_RENDER_FILE,
  type EditRenderDoc,
  editLoudnessArgs,
  editPlanDocSchema,
  editPlanFrames,
  editRenderDocSchema,
  editVideoProps,
  editVoiceTake,
  normalizeEditPlan,
  type VideoProbe,
} from "@radev/video";
// Types only: the composition imports the fonts' CSS, which only a bundler reads.
import type { EditVideoProps } from "@radev/video/render";
import type { Logger } from "../logger";

// `edit.render` (ADR 0037, E7), after «Exportar»: the same composition the editor plays, with the
// 1920 px copies, the music made by code if none was uploaded and the brand's logo copied into the
// edit's folder. Then ffmpeg leaves the sound at −14 LUFS and the MP4 is checked. The edit moves on
// to the review.

export type RenderEditDeps = {
  getEdit(id: string): Promise<Edit | null>;
  currentPlan(editId: string): Promise<{ version: number; data: unknown } | null>;
  currentVoice(editId: string): Promise<{ version: number; data: unknown } | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  /** The brand's colors, type and logo (a path in MEDIA_DIR); null without a brand. */
  brand(brandId: string): Promise<BrandVideoStyle | null>;
  /** Files of MEDIA_DIR, by relative path. */
  exists(path: string): Promise<boolean>;
  copy(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Writes the music made by code at that path (relative to MEDIA_DIR). */
  writeBed(path: string): Promise<void>;
  absolute(path: string): string;
  /** Remotion; returns the milliseconds it took. One render at a time (the caller's lock). */
  render(props: EditVideoProps, publicDir: string, outFile: string): Promise<number>;
  ffmpeg(args: readonly string[]): Promise<unknown>;
  probe(absolutePath: string): Promise<VideoProbe>;
  /** Saves the render document and moves the edit on to the review, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  recordRender(editId: string, seconds: number): Promise<void>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  now(): Date;
  log: Logger;
};

export type RenderOutcome = "skipped" | "rendered" | "failed";

const RAW = "render/raw.mp4";

export async function renderEdit(deps: RenderEditDeps, job: EditRenderJob): Promise<RenderOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "rendering") return "skipped";
  const folder = `edits/${edit.id}`;

  const planDoc = await deps.currentPlan(edit.id);
  const parsed = editPlanDocSchema.safeParse(planDoc?.data);
  if (!planDoc || !parsed.success) return failed(deps, edit, "No se pudo leer el corte.", false);
  const plan = normalizeEditPlan(parsed.data, edit.format);
  const voiceDoc = await deps.currentVoice(edit.id);
  const assets = await deps.listAssets(edit.id);

  // «Exportar» already checked it; the plan may not have changed since, but nothing is rendered
  // with a number that is not in the data (rule 9) or a voice that does not fit.
  const usable = assets.filter((a) => a.preparedAt && !a.problem);
  const problems = [
    ...checkEditPlan(plan, {
      assets: usable.map(({ ref, kind, seconds }) => ({ ref, kind, seconds })),
      brief: edit.brief,
      facts: edit.facts,
      voice: edit.voiceSource,
    }),
    ...checkEditVoice(plan, editVoiceTake(voiceDoc?.data), edit.voiceSource),
  ];
  if (problems.length > 0) {
    const list = problems.slice(0, 3).join(" ");
    return failed(deps, edit, `Antes de exportar, falta resolver: ${list}`, false);
  }
  for (const scene of plan.scenes) {
    const asset = usable.find((a) => a.ref === scene.asset);
    if (!asset?.preparedFile || !(await deps.exists(asset.preparedFile))) {
      return failed(
        deps,
        edit,
        `Falta la copia de «${scene.asset}»: los originales se borraron o no se prepararon.`,
        false,
      );
    }
  }

  try {
    // The brand's logo goes into the edit's folder: the render only reads from it.
    const style = edit.brandId ? await deps.brand(edit.brandId) : null;
    let brandLogo: string | null = null;
    if (style?.logo && !usable.some((a) => a.kind === "logo")) {
      const extension = style.logo.slice(style.logo.lastIndexOf(".") + 1).toLowerCase();
      brandLogo = `brand/logo.${extension}`;
      await deps.copy(style.logo, `${folder}/${brandLogo}`);
    }
    let bed: string | null = null;
    if (plan.music.asset === null) {
      if (!(await deps.exists(`${folder}/${EDIT_MUSIC_BED}`))) {
        await deps.writeBed(`${folder}/${EDIT_MUSIC_BED}`);
      }
      bed = EDIT_MUSIC_BED;
    }

    const props = editVideoProps({
      edit,
      plan,
      assets,
      voice: voiceDoc?.data ?? null,
      brand: { accent: style?.accent ?? null, font: style?.font ?? null },
      copies: "render",
      brandLogo,
      bed,
      base: "",
    });
    const frames = editPlanFrames(props.plan);
    deps.log.info("rendering edit", { frames, scenes: plan.scenes.length });
    const renderMs = await deps.render(
      props,
      deps.absolute(folder),
      deps.absolute(`${folder}/${RAW}`),
    );
    const out = deps.absolute(`${folder}/${EDIT_RENDER_FILE}`);
    await deps.ffmpeg(editLoudnessArgs(deps.absolute(`${folder}/${RAW}`), out));
    await deps.remove(`${folder}/${RAW}`);

    const probe = await deps.probe(out);
    const errors = checkEditRender(edit.format, probe, frames);
    if (errors.length > 0) {
      return failed(deps, edit, `El video no pasó el control: ${errors.join("; ")}.`, true);
    }
    const doc: EditRenderDoc = editRenderDocSchema.parse({
      file: EDIT_RENDER_FILE,
      seconds: Math.round(probe.seconds * 100) / 100,
      bytes: probe.bytes,
      width: probe.width,
      height: probe.height,
      renderMs,
      planVersion: planDoc.version,
      voiceVersion: voiceDoc?.version ?? null,
    });
    const outcome = await deps.complete(edit.id, [{ kind: "render", data: doc, origin: "office" }]);
    await deps.recordRender(edit.id, Math.round(renderMs / 1000));
    deps.log.info("edit rendered", { seconds: doc.seconds, renderMs, bytes: doc.bytes });
    return outcome.ok ? "rendered" : "skipped";
  } catch (error) {
    deps.log.warn("edit render failed", { error: error instanceof Error ? error.message : error });
    // Thrown: pg-boss tries once more, and the last try leaves the failure (start.ts).
    throw error;
  }
}

async function failed(
  deps: RenderEditDeps,
  edit: Edit,
  message: string,
  retryable: boolean,
): Promise<RenderOutcome> {
  deps.log.warn("edit not rendered", { message });
  await deps.fail(edit.id, { stage: "rendering", message, retryable, at: deps.now() });
  return "failed";
}

import { canRunEditJob, type EditFailure, type EditRenderJob } from "@radev/core";
import {
  type Edit,
  type EditDocumentOut,
  type EditTransitionOutcome,
  editCondition,
} from "@radev/db";
import {
  BEFORE_AFTER_FILE,
  type BeforeAfterProps,
  beforeAfterProps,
  type CameraVideoProps,
  cameraVideoFrames,
  canBeforeAfter,
  checkEditRender,
  EDIT_RENDER_FILE,
  type EditRenderDoc,
  editLoudnessArgs,
  editRenderDocSchema,
  type VideoProbe,
} from "@radev/video";
import type { Logger } from "../logger";
import { MASKS_FOLDER } from "./behind";
import { type ComposeCameraDeps, type ComposedCamera, composeCamera } from "./camera-compose";

// `edit.render` of an on-camera video (ADR 0037, C4c), after «Exportar»: the recording's voice
// cleaned as in C0, the music and the effects the code makes for this cut (the same numbers the
// panel plays), the brand's logo copied into the edit's folder, and the same composition the
// editor plays with the 1920 px copies. Then ffmpeg leaves the sound at −14 LUFS and the MP4 is
// checked. The edit moves on to the review, like the ones made from takes (E7).

export type RenderCameraDeps = ComposeCameraDeps & {
  getEdit(id: string): Promise<Edit | null>;
  removeFolder(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Remotion; returns the milliseconds it took. One render at a time (the caller's lock). */
  render(props: CameraVideoProps, publicDir: string, outFile: string): Promise<number>;
  /** The same, of the «antes y después», over the finished video. */
  renderBeforeAfter(props: BeforeAfterProps, publicDir: string, outFile: string): Promise<number>;
  probe(absolutePath: string): Promise<VideoProbe>;
  /** Saves the render document and moves the edit on to the review, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  recordRender(editId: string, seconds: number): Promise<void>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  now(): Date;
  log: Logger;
};

export type CameraRenderOutcome = "skipped" | "rendered" | "failed";

const RAW = "render/raw.mp4";

export async function renderCameraEdit(
  deps: RenderCameraDeps,
  job: EditRenderJob,
): Promise<CameraRenderOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "rendering" || edit.kind !== "camera") return "skipped";
  const folder = `edits/${edit.id}`;

  try {
    const composed = await composeCamera(deps, edit);
    if (!composed.ok) return failed(deps, edit, composed.message);
    const { props } = composed;

    const frames = cameraVideoFrames(props);
    deps.log.info("rendering camera edit", { frames, pieces: props.pieces.length });
    const renderMs = await deps.render(
      props,
      deps.absolute(folder),
      deps.absolute(`${folder}/${RAW}`),
    );
    const out = deps.absolute(`${folder}/${EDIT_RENDER_FILE}`);
    await deps.ffmpeg(editLoudnessArgs(deps.absolute(`${folder}/${RAW}`), out));
    await deps.remove(`${folder}/${RAW}`);
    if (props.behind.length > 0) await deps.removeFolder(`${folder}/${MASKS_FOLDER}`);

    const probe = await deps.probe(out);
    const errors = checkEditRender(edit.format, probe, frames);
    if (errors.length > 0) {
      return failed(deps, edit, `El video no pasó el control: ${errors.join("; ")}.`, true);
    }
    const second = await beforeAfter(deps, edit, composed, frames);
    const doc: EditRenderDoc = editRenderDocSchema.parse({
      file: EDIT_RENDER_FILE,
      seconds: Math.round(probe.seconds * 100) / 100,
      bytes: probe.bytes,
      width: probe.width,
      height: probe.height,
      renderMs,
      planVersion: composed.planVersion,
      voiceVersion: null,
      ...(second ? { beforeAfter: second.made } : {}),
    });
    const outcome = await deps.complete(edit.id, [{ kind: "render", data: doc, origin: "office" }]);
    await deps.recordRender(edit.id, Math.round((renderMs + (second?.ms ?? 0)) / 1000));
    deps.log.info("camera edit rendered", { seconds: doc.seconds, renderMs, bytes: doc.bytes });
    return outcome.ok ? "rendered" : "skipped";
  } catch (error) {
    deps.log.warn("camera render failed", {
      error: error instanceof Error ? error.message : error,
    });
    await deps.removeFolder(`${folder}/${MASKS_FOLDER}`).catch(() => {});
    // Thrown: pg-boss tries once more, and the last try leaves the failure (start.ts).
    throw error;
  }
}

/**
 * The «antes y después», if the operator asked for it: drawn over the video just exported. The video
 * never waits for it to be right: if it cannot be made, the review says so.
 */
async function beforeAfter(
  deps: RenderCameraDeps,
  edit: Edit,
  { plan, props, transcript }: Extract<ComposedCamera, { ok: true }>,
  frames: number,
): Promise<{ ms: number; made: NonNullable<EditRenderDoc["beforeAfter"]> } | null> {
  const folder = `edits/${edit.id}`;
  const file = `${folder}/${BEFORE_AFTER_FILE}`;
  // One from an export before this one is of another cut.
  await deps.remove(file);
  if (!plan.beforeAfter || !canBeforeAfter(edit.format)) return null;
  try {
    const ms = await deps.renderBeforeAfter(
      beforeAfterProps(plan.beforeAfter, props, transcript, EDIT_RENDER_FILE),
      deps.absolute(folder),
      deps.absolute(file),
    );
    const probe = await deps.probe(deps.absolute(file));
    const errors = checkEditRender(edit.format, probe, frames);
    if (errors.length > 0) throw new Error(errors.join("; "));
    deps.log.info("before and after rendered", { renderMs: ms, bytes: probe.bytes });
    return { ms, made: { file: BEFORE_AFTER_FILE, bytes: probe.bytes } };
  } catch (error) {
    deps.log.warn("before and after failed", {
      error: error instanceof Error ? error.message : error,
    });
    await deps.remove(file).catch(() => {});
    return {
      ms: 0,
      made: { problem: "No se pudo armar el antes y después. Volvé al editor y exportá de nuevo." },
    };
  }
}

async function failed(
  deps: RenderCameraDeps,
  edit: Edit,
  message: string,
  retryable = false,
): Promise<CameraRenderOutcome> {
  deps.log.warn("camera edit not rendered", { message });
  await deps.fail(edit.id, { stage: "rendering", message, retryable, at: deps.now() });
  return "failed";
}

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
  CAMERA_EFFECTS_FILE,
  CAMERA_MUSIC_FILE,
  CAMERA_MUSIC_PEAK,
  CAMERA_VOICE_FILE,
  type CameraVideoProps,
  cameraCatalogSchema,
  cameraExportProblems,
  cameraPlanDocSchema,
  cameraVideoFrames,
  cameraVideoProps,
  cameraVoiceArgs,
  cameraVoiceFile,
  checkEditRender,
  cutPieces,
  EDIT_FPS,
  EDIT_RENDER_FILE,
  type EditRenderDoc,
  editLoudnessArgs,
  editRenderDocSchema,
  editTranscriptDocSchema,
  makeEffects,
  makeMusic,
  partIndexAt,
  recordingParts,
  sameRecordings,
  type VideoProbe,
  wavBytes,
  withCameraSound,
} from "@radev/video";
import type { Logger } from "../logger";
import { type BehindDeps, MASKS_FOLDER, placeTextsBehind } from "./behind";

// `edit.render` of an on-camera video (ADR 0037, C4c), after «Exportar»: the recording's voice
// cleaned as in C0, the music and the effects the code makes for this cut (the same numbers the
// panel plays), the brand's logo copied into the edit's folder, and the same composition the
// editor plays with the 1920 px copies. Then ffmpeg leaves the sound at −14 LUFS and the MP4 is
// checked. The edit moves on to the review, like the ones made from takes (E7).

export type RenderCameraDeps = {
  getEdit(id: string): Promise<Edit | null>;
  currentDocument(
    editId: string,
    kind: "transcript" | "catalog" | "plan",
  ): Promise<{ version: number; data: unknown } | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  /** The brand's colors, type and logo (a path in MEDIA_DIR); null without a brand. */
  brand(brandId: string): Promise<BrandVideoStyle | null>;
  /** Files of MEDIA_DIR, by relative path. */
  exists(path: string): Promise<boolean>;
  copy(from: string, to: string): Promise<void>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  read: BehindDeps["read"];
  removeFolder(path: string): Promise<void>;
  /** Loads the model that cuts the person out (C7), in the same turn as the renders. */
  withCutOut: BehindDeps["withCutOut"];
  /** Makes a folder of MEDIA_DIR (ffmpeg does not). */
  makeDir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  absolute(path: string): string;
  /** Remotion; returns the milliseconds it took. One render at a time (the caller's lock). */
  render(props: CameraVideoProps, publicDir: string, outFile: string): Promise<number>;
  ffmpeg(args: readonly string[]): Promise<unknown>;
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

  const [planDoc, transcriptDoc, catalogDoc] = await Promise.all([
    deps.currentDocument(edit.id, "plan"),
    deps.currentDocument(edit.id, "transcript"),
    deps.currentDocument(edit.id, "catalog"),
  ]);
  const plan = cameraPlanDocSchema.safeParse(planDoc?.data);
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  if (!planDoc || !plan.success) return failed(deps, edit, "No se pudo leer el corte.");
  if (!transcript.success || !sameRecordings(plan.data, transcript.data)) {
    return failed(deps, edit, "El corte es de otra grabación: volvé al editor.");
  }
  const catalog = cameraCatalogSchema.safeParse(catalogDoc?.data);
  const problems = cameraExportProblems(
    plan.data,
    transcript.data,
    catalog.success ? catalog.data : { clips: [], moments: [] },
  );
  if (problems.length > 0) {
    return failed(deps, edit, `Antes de exportar, falta resolver: ${problems[0]}`);
  }

  const assets = await deps.listAssets(edit.id);
  const usable = assets.filter((a) => a.preparedAt && !a.problem);
  // The recordings, in order; only the ones the cut uses have to be there.
  const parts = recordingParts(transcript.data);
  const recordings = parts.map((part) => {
    const asset = usable.find((a) => a.id === part.assetId);
    return {
      file: asset?.preparedFile ?? "",
      width: asset?.width ?? 0,
      height: asset?.height ?? 0,
    };
  });
  const used = new Set(
    cutPieces(transcript.data, plan.data.pieces).map((piece) =>
      partIndexAt(parts, piece.source / EDIT_FPS),
    ),
  );
  for (const i of used) {
    const file = recordings[i]?.file;
    if (!file || !(await deps.exists(file))) {
      return failed(deps, edit, "Falta la copia de la grabación: los originales se borraron.");
    }
  }
  for (const cover of plan.data.covers) {
    const asset = usable.find((a) => a.ref === cover.asset);
    if (!asset?.preparedFile || !(await deps.exists(asset.preparedFile))) {
      return failed(
        deps,
        edit,
        `Falta la copia de «${cover.asset}»: los originales se borraron o no se prepararon.`,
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
    const bare = cameraVideoProps({
      edit,
      plan: plan.data,
      transcript: transcript.data,
      assets,
      brand: { accent: style?.accent ?? null, font: style?.font ?? null },
      brandLogo,
      copies: "render",
      base: "",
    });
    if (!bare) return failed(deps, edit, "Falta la copia de la grabación.");

    // The sound: the clean voice, and what the code makes for this cut.
    await deps.makeDir(
      `${folder}/${CAMERA_VOICE_FILE.slice(0, CAMERA_VOICE_FILE.lastIndexOf("/"))}`,
    );
    const voices: (string | null)[] = [];
    for (const [i, { file }] of recordings.entries()) {
      const voice = used.has(i) ? cameraVoiceFile(i) : null;
      voices.push(voice);
      if (!voice) continue;
      await deps.ffmpeg(cameraVoiceArgs(deps.absolute(file), deps.absolute(`${folder}/${voice}`)));
    }
    const { make } = bare.sound;
    if (make.music) {
      await deps.write(
        `${folder}/${CAMERA_MUSIC_FILE}`,
        wavBytes(makeMusic(make.music), CAMERA_MUSIC_PEAK),
      );
    }
    if (make.effects) {
      await deps.write(
        `${folder}/${CAMERA_EFFECTS_FILE}`,
        wavBytes(makeEffects(make.effects, make.seconds, make.kit)),
      );
    }
    const placed = await placeTextsBehind(deps, {
      props: bare,
      folder,
      recordings,
    });
    const props = withCameraSound(placed, {
      music: make.music ? CAMERA_MUSIC_FILE : null,
      effects: make.effects ? CAMERA_EFFECTS_FILE : null,
      voices,
    });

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
    if (bare.behind.length > 0) await deps.removeFolder(`${folder}/${MASKS_FOLDER}`);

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
      voiceVersion: null,
    });
    const outcome = await deps.complete(edit.id, [{ kind: "render", data: doc, origin: "office" }]);
    await deps.recordRender(edit.id, Math.round(renderMs / 1000));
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

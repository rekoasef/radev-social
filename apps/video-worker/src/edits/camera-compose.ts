import type { Edit, EditAsset } from "@radev/db";
import type { BrandVideoStyle } from "@radev/slides";
import {
  CAMERA_EFFECTS_FILE,
  CAMERA_MUSIC_FILE,
  CAMERA_VOICE_FILE,
  type CameraPlanDoc,
  type CameraVideoProps,
  cameraCatalogSchema,
  cameraExportProblems,
  cameraPlanDocSchema,
  cameraVideoProps,
  cameraVoiceArgs,
  cameraVoiceFile,
  cutPieces,
  EDIT_FPS,
  type EditTranscriptDoc,
  editTranscriptDocSchema,
  makeEffects,
  makeMusic,
  musicPeak,
  partIndexAt,
  recordingParts,
  sameRecordings,
  wavBytes,
  withCameraSound,
} from "@radev/video";
import { type BehindDeps, cutOutForPanel, MASKS_FOLDER, placeTextsBehind } from "./behind";

// An on-camera video put together, ready to be drawn: the clean voice, the music and the effects the
// code makes for its cut, and the person cut out for the texts behind. The export (./camera-render)
// and the check (./camera-review, ADR 0051) go through here, so what is checked is what comes out.

export type ComposeCameraDeps = Pick<BehindDeps, "makeDir" | "read" | "withCutOut" | "log"> & {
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
  absolute(path: string): string;
  ffmpeg(args: readonly string[]): Promise<unknown>;
};

export type ComposedCamera =
  | {
      ok: true;
      props: CameraVideoProps;
      planVersion: number;
      plan: CameraPlanDoc;
      transcript: EditTranscriptDoc;
    }
  | { ok: false; message: string };

/** `scratch`: a folder inside the edit's (ending in `/`) for the files made here, or "". */
export async function composeCamera(
  deps: ComposeCameraDeps,
  edit: Edit,
  scratch = "",
  /** Only these frames will be drawn (the check): nobody is cut out in the others. */
  drawn?: (props: CameraVideoProps) => readonly number[],
): Promise<ComposedCamera> {
  const folder = `edits/${edit.id}`;

  const [planDoc, transcriptDoc, catalogDoc] = await Promise.all([
    deps.currentDocument(edit.id, "plan"),
    deps.currentDocument(edit.id, "transcript"),
    deps.currentDocument(edit.id, "catalog"),
  ]);
  const plan = cameraPlanDocSchema.safeParse(planDoc?.data);
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  if (!planDoc || !plan.success) return { ok: false, message: "No se pudo leer el corte." };
  if (!transcript.success || !sameRecordings(plan.data, transcript.data)) {
    return { ok: false, message: "El corte es de otra grabación: volvé al editor." };
  }
  const catalog = cameraCatalogSchema.safeParse(catalogDoc?.data);
  const problems = cameraExportProblems(
    plan.data,
    transcript.data,
    catalog.success ? catalog.data : { clips: [], moments: [] },
  );
  if (problems.length > 0) {
    return { ok: false, message: `Antes de exportar, falta resolver: ${problems[0]}` };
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
      return { ok: false, message: "Falta la copia de la grabación: los originales se borraron." };
    }
  }
  for (const cover of plan.data.covers) {
    const asset = usable.find((a) => a.ref === cover.asset);
    if (!asset?.preparedFile || !(await deps.exists(asset.preparedFile))) {
      return {
        ok: false,
        message: `Falta la copia de «${cover.asset}»: los originales se borraron o no se prepararon.`,
      };
    }
  }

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
  if (!bare) return { ok: false, message: "Falta la copia de la grabación." };

  // The sound: the clean voice, and what the code makes for this cut.
  await deps.makeDir(
    `${folder}/${scratch}${CAMERA_VOICE_FILE.slice(0, CAMERA_VOICE_FILE.lastIndexOf("/"))}`,
  );
  const voices: (string | null)[] = [];
  for (const [i, { file }] of recordings.entries()) {
    const voice = used.has(i) ? `${scratch}${cameraVoiceFile(i)}` : null;
    voices.push(voice);
    if (!voice) continue;
    await deps.ffmpeg(cameraVoiceArgs(deps.absolute(file), deps.absolute(`${folder}/${voice}`)));
  }
  const { make } = bare.sound;
  if (make.music) {
    await deps.write(
      `${folder}/${scratch}${CAMERA_MUSIC_FILE}`,
      wavBytes(makeMusic(make.music), musicPeak(make.music.track)),
    );
  }
  if (make.effects) {
    await deps.write(
      `${folder}/${scratch}${CAMERA_EFFECTS_FILE}`,
      wavBytes(makeEffects(make.effects, make.seconds, make.kit)),
    );
  }
  const placed = await placeTextsBehind(deps, {
    props: bare,
    folder,
    recordings,
    masks: `${scratch}${MASKS_FOLDER}`,
  });
  const inFront = await cutOutForPanel(deps, {
    props: placed,
    folder,
    recordings,
    only: drawn?.(placed),
  });
  const props = withCameraSound(inFront, {
    music: make.music ? `${scratch}${CAMERA_MUSIC_FILE}` : null,
    effects: make.effects ? `${scratch}${CAMERA_EFFECTS_FILE}` : null,
    voices,
  });
  return {
    ok: true,
    props,
    planVersion: planDoc.version,
    plan: plan.data,
    transcript: transcript.data,
  };
}

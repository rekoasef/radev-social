import { posix } from "node:path";
import {
  canRunEditJob,
  type EditFailure,
  type EditPrepareJob,
  isSceneAssetKind,
} from "@radev/core";
import type {
  Edit,
  EditAsset,
  EditAssetFrame,
  EditTransitionOutcome,
  PreparedAsset,
} from "@radev/db";
import { editCondition } from "@radev/db";
import {
  editFramePath,
  frameArgs,
  framePlan,
  parseEditProbe,
  prepareArgs,
  preparedPath,
  proxyPath,
  unusableReason,
} from "@radev/video";
import type { Logger } from "../logger";

// `edit.prepare` (ADR 0037): measures every uploaded file, makes the copies the render and the
// editor use (normal colors, H.264; see `prepareArgs`) and the small frames the AI looks at.
// A file that cannot be used is marked with its reason and the others go on. Each file is saved
// as soon as it is ready, so running the job again only does what is missing (rule 8).

export type PrepareEditDeps = {
  getEdit(id: string): Promise<Edit | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  setPrepared(assetId: string, prepared: PreparedAsset): Promise<void>;
  setProblem(assetId: string, problem: string): Promise<void>;
  /** Moves the edit on: to the AI's first cut or, on camera, to the transcript. */
  complete(editId: string): Promise<EditTransitionOutcome>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  /** Puts a file uploaded from the editor among what the cut can show. */
  addToCatalog(editId: string, asset: EditAsset, shows: string): Promise<void>;
  /** Deletes what half-finished uploads left behind. */
  clearUploads(editId: string): Promise<void>;
  /** Absolute path of a file of MEDIA_DIR (throws on a path that is not ours). */
  absolute(relativePath: string): string;
  ensureDir(relativePath: string): Promise<void>;
  ffmpeg(args: readonly string[]): Promise<unknown>;
  /** Where the face is all along a recording; null if it cannot be followed. */
  findFaces(
    absolutePath: string,
    video: { seconds: number; width: number; height: number },
  ): Promise<PreparedAsset["faces"]>;
  /** The JSON of ffprobe for an absolute path. */
  ffprobe(absolutePath: string): Promise<unknown>;
  now(): Date;
  log: Logger;
};

export type PrepareOutcome = "skipped" | "prepared" | "failed";

const NO_RECORDING =
  "La grabación a cámara no se pudo usar: mirá su problema, volvé a subirla y probá de nuevo.";
const NO_USABLE =
  "Ningún video ni foto se pudo usar: mirá el problema de cada archivo, volvé a subir y probá de nuevo.";

export async function prepareEdit(
  deps: PrepareEditDeps,
  job: EditPrepareJob,
): Promise<PrepareOutcome> {
  const edit = await deps.getEdit(job.editId);
  if (edit && job.assetId) return prepareAdded(deps, edit, job.assetId, job.shows ?? "");
  if (!edit || !canRunEditJob(edit.stage, editCondition(edit), deps.now())) return "skipped";
  if (edit.stage !== "preparing") return "skipped";
  await deps.clearUploads(edit.id);

  for (const asset of await deps.listAssets(edit.id)) {
    if (asset.preparedAt || asset.problem || !asset.file) continue;
    await prepareOne(deps, edit.id, asset, asset.file);
  }

  const onCamera = edit.kind === "camera";
  const usable = (await deps.listAssets(edit.id)).some(
    (asset) =>
      (onCamera ? asset.recording : isSceneAssetKind(asset.kind)) &&
      asset.preparedAt &&
      !asset.problem,
  );
  if (!usable) {
    await deps.fail(edit.id, {
      stage: "preparing",
      message: onCamera ? NO_RECORDING : NO_USABLE,
      retryable: false,
      at: deps.now(),
    });
    return "failed";
  }
  const outcome = await deps.complete(edit.id);
  return outcome.ok ? "prepared" : "skipped";
}

/** A file uploaded from the editor (ADR 0054): prepared by itself, and the cut can show it. */
async function prepareAdded(
  deps: PrepareEditDeps,
  edit: Edit,
  assetId: string,
  shows: string,
): Promise<PrepareOutcome> {
  if (edit.stage === "archived") return "skipped";
  const find = async () => (await deps.listAssets(edit.id)).find((a) => a.id === assetId);
  const asset = await find();
  if (!asset?.file || asset.problem) return "skipped";
  if (!asset.preparedAt) await prepareOne(deps, edit.id, asset, asset.file);
  const ready = await find();
  if (!ready?.preparedAt || ready.problem) return "failed";
  await deps.addToCatalog(edit.id, ready, shows || ready.originalName);
  return "prepared";
}

/** Prepares a file and saves how it went. */
async function prepareOne(
  deps: PrepareEditDeps,
  editId: string,
  asset: EditAsset,
  file: string,
): Promise<void> {
  const started = Date.now();
  try {
    const result = await prepareAsset(deps, editId, asset, file);
    if (typeof result === "string") await deps.setProblem(asset.id, result);
    else await deps.setPrepared(asset.id, result);
    deps.log.info("asset prepared", {
      ref: asset.ref,
      ok: typeof result !== "string",
      ms: Date.now() - started,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.log.warn("asset not prepared", { ref: asset.ref, error: message });
    await deps.setProblem(asset.id, "No se pudo preparar: puede estar dañado.");
  }
}

/** The prepared copy and frames of one file, or why it cannot be used. */
async function prepareAsset(
  deps: PrepareEditDeps,
  editId: string,
  asset: EditAsset,
  file: string,
): Promise<PreparedAsset | string> {
  const folder = `edits/${editId}`;
  const input = deps.absolute(file);
  const probe = parseEditProbe(await deps.ffprobe(input).catch(() => null));
  const reason = unusableReason(asset.kind, probe);
  if (reason !== null || !probe) return reason ?? "No se pudo leer el archivo.";
  if (asset.recording && !probe.hasAudio) {
    return "La grabación no tiene sonido: hace falta la voz de quien habla.";
  }

  const prepared = `${folder}/${preparedPath(asset.ref, asset.kind)}`;
  const proxy = asset.kind === "video" ? `${folder}/${proxyPath(asset.ref)}` : undefined;
  await deps.ensureDir(posix.dirname(prepared));
  if (proxy) await deps.ensureDir(posix.dirname(proxy));
  const outputs = {
    prepared: deps.absolute(prepared),
    ...(proxy ? { proxy: deps.absolute(proxy) } : {}),
  };
  await deps.ffmpeg(prepareArgs(asset.kind, input, outputs, probe));
  const measured = parseEditProbe(await deps.ffprobe(deps.absolute(prepared)));
  if (!measured) return "La copia preparada no se pudo leer.";

  const frames: EditAssetFrame[] = [];
  if (asset.kind === "video" || asset.kind === "photo") {
    const times = asset.kind === "video" ? framePlan(measured.seconds ?? 0, asset.recording) : [0];
    await deps.ensureDir(`${folder}/frames/${asset.ref}`);
    for (const at of times) {
      const file = `${folder}/${editFramePath(asset.ref, at)}`;
      await deps.ffmpeg(frameArgs(deps.absolute(proxy ?? prepared), at, deps.absolute(file)));
      frames.push({ at, file });
    }
  }
  // Without it the camera looks at one point, as before: no reason to lose the recording.
  const { seconds, width, height } = measured;
  const faces =
    asset.recording && asset.kind === "video" && seconds && width && height
      ? await deps
          .findFaces(deps.absolute(proxy ?? prepared), { seconds, width, height })
          .catch((error) => {
            deps.log.warn("face not followed", { ref: asset.ref, error });
            return null;
          })
      : null;
  const timed = asset.kind === "video" || asset.kind === "music" || asset.kind === "voice";
  return {
    seconds: timed ? measured.seconds : null,
    width: measured.width,
    height: measured.height,
    preparedFile: prepared,
    frames,
    faces,
  };
}

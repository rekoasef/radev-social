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
  asksLength,
  brandLookSchema,
  CAMERA_CATALOG_RULES,
  CAMERA_MARK_RULES,
  type CameraCatalog,
  type CameraClip,
  type CameraLook,
  type CameraPlanAnswer,
  type CameraPlanDoc,
  type CameraPointing,
  type ColorSettings,
  cameraCatalogAnswerSchema,
  cameraCatalogJson,
  cameraCatalogPrompt,
  cameraCatalogSchema,
  cameraClipsJson,
  cameraLookOf,
  cameraMarkPrompt,
  cameraPlanAnswerSchema,
  cameraPlanCorrection,
  cameraPlanDoc,
  cameraPlanDocSchema,
  cameraPlanJson,
  cameraPlanPrompt,
  cameraPlanRules,
  cameraReviewCorrection,
  cameraReviewDocSchema,
  cameraRoomText,
  cameraTranscriptText,
  cameraTypeSchema,
  checkCameraEffects,
  checkCameraGraphics,
  checkCameraLabels,
  checkCameraMoves,
  checkCameraOrders,
  checkCameraPanel,
  checkCameraPlan,
  checkCameraTexts,
  checkEffectsCount,
  chooseLook,
  clearUnderPanel,
  colorSchema,
  coverOfWord,
  cutCovers,
  cutPadding,
  cutPieces,
  EDIT_FPS,
  EDIT_SIZE,
  type EditTranscriptDoc,
  editTranscriptDocSchema,
  isNaturalColor,
  keepDesigns,
  keptWord,
  type LookOffer,
  labelsWherePointed,
  lookJson,
  lookOffer,
  lookSize,
  markAnswerSchema,
  markBoxOf,
  mergeCatalog,
  POINTING_PROMPT,
  pickPlanFrames,
  pointedPlaces,
  pointingAnswerSchema,
  pointingJson,
  pointingLooks,
  pointingRules,
  problemsToCorrect,
  recordingParts,
  recordingScriptDocSchema,
  recordingScriptText,
  sameRecordings,
  uncataloguedClips,
  withBrandClosing,
  withoutBadParts,
  wordFrame,
} from "@radev/video";
import type { EditAi } from "../ai";
import type { Logger } from "../logger";
import { designGraphics, type GraphicDeps } from "./camera-graphics";
import { aiMessage, MAX_PLAN_FRAMES, type PlanOutcome } from "./plan";

// `edit.plan` of an on-camera video (ADR 0037, C2). Two requests: what each filler take shows, kept
// in its own document so every take is looked at once; and the cut, with word numbers of the
// transcript. The code checks the cut and gives it back once. If after that only a take is wrong, it
// goes out and the talk stays.

export type PlanCameraDeps = GraphicDeps & {
  getEdit(id: string): Promise<Edit | null>;
  listAssets(editId: string): Promise<EditAsset[]>;
  currentDocument(
    editId: string,
    kind: "transcript" | "catalog" | "plan" | "script" | "check",
  ): Promise<{ version: number; data: unknown } | null>;
  /** Saves the catalog by itself: a cut that fails later does not look at the takes again. */
  saveDocument(editId: string, document: EditDocumentOut): Promise<unknown>;
  ai: EditAi;
  /** Saves the documents and moves the edit on to the editor, in one transaction. */
  complete(editId: string, documents: EditDocumentOut[]): Promise<EditTransitionOutcome>;
  fail(editId: string, failure: EditFailure): Promise<void>;
  absolute(relativePath: string): string;
  readFile(absolutePath: string): Promise<Uint8Array>;
  /** A frame of a prepared file at a second, big (`lookFrameArgs`, JPEG). */
  frameAt(absolutePath: string, second: number): Promise<Uint8Array>;
  /** The color the brand's new edits start with (ADR 0043, K3), unvalidated, or null. */
  brandColor(brandId: string): Promise<unknown>;
  /** The phrase the brand's new videos end with (ADR 0046), unvalidated, or null. */
  brandClosing(brandId: string): Promise<unknown>;
  /** The types the brand's new videos start with (ADR 0047), unvalidated, or null. */
  brandType(brandId: string): Promise<unknown>;
  /** The whole look the brand fixed for its new videos (ADR 0054), if any. */
  brandLook(brandId: string): Promise<unknown>;
  /** The cuts of the brand's last on-camera videos, the newest first (ADR 0052), unvalidated. */
  recentPlans(edit: Edit): Promise<unknown[]>;
  now(): Date;
  log: Logger;
};

// It decides the camera and the effects too (ADR 0053, D3): up to 6.4 min with a real recording.
const AI_TIMEOUT_MS = 12 * 60_000;
/** A few frames and a short answer: if it takes longer, the cut goes on without it. */
const POINTING_TIMEOUT_MS = 3 * 60_000;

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
  const recordings = assets.filter((a) => a.recording);
  const [transcriptDoc, catalogDoc, planDoc, scriptDoc, checkDoc] = await Promise.all([
    deps.currentDocument(edit.id, "transcript"),
    deps.currentDocument(edit.id, "catalog"),
    deps.currentDocument(edit.id, "plan"),
    deps.currentDocument(edit.id, "script"),
    deps.currentDocument(edit.id, "check"),
  ]);
  const transcript = editTranscriptDocSchema.safeParse(transcriptDoc?.data);
  const parts = transcript.success ? recordingParts(transcript.data) : [];
  if (
    !transcript.success ||
    recordings.length !== parts.length ||
    !parts.every((part, i) => part.assetId === recordings[i]?.id)
  ) {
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
  const current =
    previous.success && sameRecordings(previous.data, transcript.data) ? previous.data : null;
  const hasCatalog = catalog.moments.length > 0;
  // What the person meant to say, if they recorded from a script (ADR 0044, G3).
  const script = recordingScriptDocSchema.safeParse(scriptDoc?.data);
  const hasScript = script.success;
  // Only an edit's first cut chooses the look (ADR 0052): after that it is the operator's.
  const offer = planDoc ? null : await firstLook(deps, edit);
  // How close the camera can get to the face in each stretch (ADR 0053, D3).
  const room = cameraRoomText(
    transcript.data,
    recordings.map((r, i) => ({
      from: parts[i]?.from ?? 0,
      width: r.width ?? 0,
      height: r.height ?? 0,
      faces: r.faces ?? null,
    })),
    EDIT_SIZE[edit.format],
  );
  // The check only sends back what it found: the texts are already in their place.
  const correcting = current !== null && !edit.note;
  const pointing = correcting ? [] : await whereTheyPoint(deps, edit, recordings, transcript.data);
  const files: Record<string, string> = {
    "CLAUDE.md": cameraPlanRules({
      hasCatalog,
      hasScript,
      several: recordings.length > 1,
      hasLook: offer !== null,
    }),
    ...(offer ? { "look.json": lookJson(offer) } : {}),
    "pedido.txt": edit.brief,
    "datos.txt": edit.facts.trim() || "(el cliente no cargó datos)",
    "transcripcion.txt": cameraTranscriptText(transcript.data),
    ...(room ? { "encuadre.txt": room } : {}),
    ...(pointing.length > 0 ? { "senala.json": pointingJson(pointing) } : {}),
    ...(hasCatalog ? { "catalogo.json": cameraCatalogJson(catalog) } : {}),
    ...(current ? { "plan-actual.json": cameraPlanJson(current, catalog) } : {}),
    ...(script.success
      ? {
          "guion.txt": `Duración pensada: ${script.data.seconds} s\n\n${recordingScriptText(script.data.parts)}`,
        }
      : {}),
  };
  // What they do while they talk: what they show or point at, where they are (ADR 0053, D2).
  const images = await frames(deps, recordings);
  const ask = (prompt: string) =>
    deps.ai.run(edit, {
      task: "edit.plan",
      guides: "camera",
      prompt,
      files,
      schema: cameraPlanAnswerSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: AI_TIMEOUT_MS,
    });
  // The check sent this very cut back (ADR 0051): only what it found is corrected.
  const review = cameraReviewDocSchema.safeParse(checkDoc?.data);
  const toCorrect =
    current && planDoc && !edit.note
      ? problemsToCorrect(review.success ? review.data : null, planDoc.version)
      : [];
  const prompt =
    toCorrect.length > 0
      ? cameraReviewCorrection(toCorrect)
      : cameraPlanPrompt({ hasPlan: current !== null, note: edit.note, hasScript });
  const ids = recordings.map((r) => r.id);
  const meta = {
    assetId: transcript.data.assetId,
    ...(ids.length > 1 ? { recordings: ids } : {}),
    // A correction is still the answer to what was last asked.
    request: toCorrect.length > 0 ? (current?.request ?? null) : edit.note,
  };

  // What a free text can say besides what is said: what the client wrote, now or before.
  const given = [
    edit.brief,
    edit.facts,
    edit.note ?? "",
    current?.request ?? "",
    ...(current?.labels ?? []).map((l) => l.text),
  ].join(" ");
  let answer = await ask(prompt);
  if (!answer.ok) return failed(aiMessage(answer.error), true);
  // The talk and the takes, and the texts over the video (a number nobody said is refused here).
  const check = (cut: CameraPlanDoc) => [
    ...checkCameraPlan(cut, transcript.data, catalog),
    ...checkCameraTexts(cut, transcript.data),
    ...checkCameraOrders(cut, transcript.data),
    ...checkCameraMoves(cut, transcript.data),
    ...checkCameraEffects(cut, transcript.data, catalog.clips),
    ...checkCameraLabels(cut, transcript.data, given),
    ...checkCameraGraphics(cut, transcript.data),
    ...checkCameraPanel(cut, transcript.data, given),
    ...checkEffectsCount(cut, transcript.data),
  ];
  const planOf = (data: CameraPlanAnswer) =>
    clearUnderPanel(
      cameraPlanDoc(
        { ...data, labels: labelsWherePointed(data.labels, pointing, current?.labels ?? []) },
        transcript.data,
        catalog,
        meta,
      ),
    );
  let plan = planOf(answer.data);
  let problems = check(plan);
  // Only a first cut is told what is left over: a change the client asked for is not a reason to
  // take away more of what they say.
  const padding =
    current || edit.note || script.success
      ? []
      : cutPadding(plan, transcript.data, { anyLength: asksLength(edit.brief) });
  if (problems.length > 0 || padding.length > 0) {
    const messages = [...problems.map((p) => p.message), ...padding];
    deps.log.info("camera plan corrected", { problems: messages });
    await deps.ai.reject(answer.runId, messages);
    // A cut that was only long is good as it is: a worse second answer never takes its place.
    const good = problems.length === 0 ? { answer, plan } : null;
    const second = await ask(prompt + cameraPlanCorrection(answer.data, messages));
    if (second.ok) {
      answer = second;
      plan = planOf(second.data);
      problems = check(plan);
    } else if (!good) return failed(aiMessage(second.error), true);
    if (good && second.ok && problems.length > 0 && !withoutBadParts(plan, problems)) {
      await deps.ai.reject(
        second.runId,
        problems.map((p) => p.message),
      );
      ({ answer, plan } = good);
      problems = [];
    }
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

  plan = await placeMark(deps, edit, {
    plan,
    before: current,
    transcript: transcript.data,
    filler,
  });
  // The color (ADR 0043): what the AI chose because the recording or a guide asked for it (ADR
  // 0053, D1) wins; else a new cut keeps the operator's, even of another recording, and the first
  // one starts with the brand's. The AI sees the current color within ±60: answering it back
  // unchanged keeps the operator's exact one.
  const operatorColor = previous.success ? previous.data.color : undefined;
  const asked =
    plan.color && !(operatorColor && sameBasicColor(plan.color, operatorColor)) ? plan.color : null;
  const color = asked ?? (planDoc ? operatorColor : await firstColor(deps, edit.brandId));
  const { color: _ai, ...rest } = plan;
  plan = color ? { ...rest, color } : rest;
  // So is the style (C9).
  if (previous.success && previous.data.style) plan = { ...plan, style: previous.data.style };
  // And the types (ADR 0047) and how they come in (ADR 0048): one from before keeps the brand's.
  if (previous.success && previous.data.type) plan = { ...plan, type: previous.data.type };
  if (previous.success && previous.data.motion) plan = { ...plan, motion: previous.data.motion };
  if (previous.success && previous.data.movement) {
    plan = { ...plan, movement: previous.data.movement };
  }
  if (previous.success && previous.data.transition) {
    plan = { ...plan, transition: previous.data.transition };
  }
  if (previous.success && previous.data.look) plan = { ...plan, look: previous.data.look };
  if (previous.success && previous.data.beforeAfter) {
    plan = { ...plan, beforeAfter: previous.data.beforeAfter };
  }
  if (offer) {
    const look = chooseLook(answer.data.look, offer);
    const { style, type, motion, kit, transition, movement, track } = look;
    plan = { ...plan, look, style, type, motion, transition, movement };
    if (plan.sound) plan = { ...plan, sound: { ...plan.sound, kit, track } };
    deps.log.info("look chosen", {
      style,
      type,
      motion,
      kit,
      transition,
      movement,
      track,
      byAi: look.why !== null,
    });
  }
  // The client had seen this video and asked for one change: the check does not rewrite the texts.
  if (toCorrect.length > 0 && current?.request) plan = withTextsOf(plan, current);
  // Without an answer about the camera or the effects: a cut from before keeps the code's; any other, its own.
  if (!plan.camera && !(current && !current.camera)) {
    const camera = (current?.camera ?? []).filter((m) => keptWord(plan, m.at));
    plan = { ...plan, camera };
  }
  if (!plan.effects && !(current && !current.effects)) {
    const effects = (current?.effects ?? []).filter((e) => keptWord(plan, e.at));
    plan = { ...plan, effects };
  }
  // The sound's settings are the operator's too; where the beat and the silence go, the new cut's.
  if (previous.success && previous.data.sound && plan.sound) {
    const { beatAt, silence } = plan.sound;
    plan = { ...plan, sound: { ...previous.data.sound, beatAt, silence } };
  }
  // A cut that had the text at the start in front, chosen or from before C7, keeps it there.
  if (previous.success && previous.data.hook) {
    plan = { ...plan, hookBehind: previous.data.hookBehind ?? false };
  }

  // A cut that ended on its card goes on ending there, unless the operator changed it.
  if (previous.success && previous.data.closing) {
    plan = { ...plan, closingOver: previous.data.closingOver ?? false };
  }

  // The brand's phrase at the end (ADR 0046): only an edit's first cut looks for it.
  if (!planDoc || previous.success) {
    const phrase = !planDoc && edit.brandId ? await deps.brandClosing(edit.brandId) : null;
    plan = withBrandClosing(plan, phrase, previous.success ? previous.data : undefined);
  }

  // The graphics (ADR 0053, D5): the ones that were already drawn stay, the new ones are designed.
  plan = { ...plan, graphics: keepDesigns(plan.graphics ?? [], current?.graphics ?? []) };
  plan = await designGraphics(deps, {
    edit,
    plan,
    transcript: transcript.data,
    recordings,
    assets,
    given,
  });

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

/**
 * Where the circle goes (C6c): the AI that cut did not see the takes, so another short request
 * looks at the frame of the take at the circle's word and says where what is circled is. The same
 * word of the cut before keeps the place it had (maybe marked by hand). Not found, or the request
 * failing, leaves it without a place, so it is not drawn: a circle in the wrong place is worse
 * than none. The operator marks it in the panel.
 */
async function placeMark(
  deps: PlanCameraDeps,
  edit: Edit,
  input: {
    plan: CameraPlanDoc;
    before: CameraPlanDoc | null;
    transcript: EditTranscriptDoc;
    filler: readonly EditAsset[];
  },
): Promise<CameraPlanDoc> {
  const { plan, before, transcript, filler } = input;
  const { mark } = plan;
  if (!mark) return plan;
  const cover = coverOfWord(plan, mark.at);
  const old = before?.mark;
  const same = before && coverOfWord(before, mark.at)?.moment === cover?.moment;
  if (old?.box && old.at === mark.at && same) {
    return { ...plan, mark: { ...mark, box: old.box } };
  }
  const missing = (why: string): CameraPlanDoc => ({
    ...plan,
    doubts: [
      ...plan.doubts,
      `El círculo sobre «${mark.what}»: ${why} Marcalo en el panel o sacalo.`,
    ],
  });
  const asset = filler.find((a) => a.ref === cover?.asset);
  const second = asset ? takeSecond(plan, transcript, filler, mark.at) : null;
  const shot = second === null ? undefined : nearest(asset?.frames ?? [], second);
  if (!asset || !shot) return missing("no hay un cuadro de esa toma para ubicarlo.");
  const answer = await deps.ai.run(edit, {
    task: "edit.plan",
    prompt: cameraMarkPrompt(mark.what),
    files: { "CLAUDE.md": CAMERA_MARK_RULES },
    schema: markAnswerSchema,
    images: [
      {
        id: `${asset.ref}@${shot.at.toFixed(1)}`,
        note:
          asset.kind === "photo"
            ? `${asset.ref}, foto`
            : `${asset.ref}, segundo ${shot.at.toFixed(1)}`,
        mime: "image/jpeg",
        data: await deps.readFile(deps.absolute(shot.file)),
      },
    ],
    effort: "low",
    maxTurns: 2,
    timeoutMs: AI_TIMEOUT_MS,
  });
  if (!answer.ok) {
    deps.log.warn("circle not placed", { message: aiMessage(answer.error) });
    return missing("no se pudo ubicar.");
  }
  const box = markBoxOf(answer.data);
  deps.log.info("circle placed", { found: box !== null });
  return box ? { ...plan, mark: { ...mark, box } } : missing("la IA no lo encontró en la toma.");
}

/** The second of the take that is on screen when a word is said, or null. */
function takeSecond(
  plan: CameraPlanDoc,
  transcript: EditTranscriptDoc,
  filler: readonly EditAsset[],
  at: number,
): number | null {
  const pieces = cutPieces(transcript, plan.pieces);
  const clips = filler.map((a) => ({ ref: a.ref, seconds: a.kind === "video" ? a.seconds : null }));
  const index = plan.covers.findIndex((c) => at >= c.first && at <= c.last);
  const placed = cutCovers(plan, transcript, pieces, clips).find((c) => c.index === index);
  const frame = wordFrame(transcript, pieces, at, "start");
  if (!placed || frame === null) return null;
  return placed.clipFrom + Math.max(0, frame - placed.from) / EDIT_FPS;
}

const nearest = <T extends { at: number }>(frames: readonly T[], second: number): T | undefined =>
  [...frames].sort((a, b) => Math.abs(a.at - second) - Math.abs(b.at - second))[0];

/** The kept frames of some files, with their second, spread evenly when there are too many. */
async function frames(
  deps: Pick<PlanCameraDeps, "absolute" | "readFile">,
  assets: readonly EditAsset[],
): Promise<TaskImage[]> {
  const picked = pickPlanFrames(
    assets.map((a) => ({ ref: a.ref, frames: a.frames ?? [] })),
    MAX_PLAN_FRAMES,
  );
  const several = assets.filter((a) => a.recording).length > 1;
  const images: TaskImage[] = [];
  for (const { ref, frames: shots } of picked) {
    const asset = assets.find((a) => a.ref === ref);
    for (const shot of shots) {
      const at = shot.at.toFixed(1);
      const name = asset?.recording ? (several ? `grabación ${ref}` : "grabación") : ref;
      images.push({
        id: `${asset?.recording && !several ? "grabacion" : ref}@${at}`,
        note: asset?.kind === "photo" ? `${ref}, foto` : `${name}, segundo ${at}`,
        mime: "image/jpeg",
        data: await deps.readFile(deps.absolute(shot.file)),
      });
    }
  }
  return images;
}

/** The texts of the cut before, where their words are still in the video. */
function withTextsOf(plan: CameraPlanDoc, before: CameraPlanDoc): CameraPlanDoc {
  const kept = <T extends { at: number }>(texts: readonly T[] | undefined) =>
    (texts ?? []).filter((text) => keptWord(plan, text.at));
  return {
    ...plan,
    hook: before.hook,
    closing: before.closing,
    big: kept(before.big),
    signs: kept(before.signs),
    labels: kept(before.labels),
  };
}

/** Where they point when they say «acá» or «ahí»; without it, the cut is made as if nobody did. */
async function whereTheyPoint(
  deps: Pick<PlanCameraDeps, "absolute" | "frameAt" | "log" | "ai">,
  edit: Edit,
  recordings: readonly EditAsset[],
  transcript: EditTranscriptDoc,
): Promise<CameraPointing> {
  const looks = pointingLooks(transcript).filter(({ part, second }) => {
    const asset = recordings[part];
    return asset?.preparedFile && (!asset.seconds || second < asset.seconds);
  });
  if (looks.length === 0) return [];
  const [first] = recordings;
  // The recordings of an edit are made with the same phone.
  const size = lookSize({ width: first?.width || 1080, height: first?.height || 1920 });
  try {
    const images: TaskImage[] = [];
    for (const { at, part, second, word } of looks) {
      images.push({
        id: `${at}@${second.toFixed(2)}`,
        note: `palabra ${at}, «${word}», segundo ${second.toFixed(2)}`,
        mime: "image/jpeg",
        data: await deps.frameAt(deps.absolute(recordings[part]?.preparedFile ?? ""), second),
      });
    }
    const answer = await deps.ai.run(edit, {
      task: "edit.plan",
      prompt: POINTING_PROMPT,
      files: { "CLAUDE.md": pointingRules(size) },
      schema: pointingAnswerSchema,
      images,
      effort: "low",
      maxTurns: 4,
      timeoutMs: POINTING_TIMEOUT_MS,
    });
    if (!answer.ok) throw new Error(answer.error.message);
    const places = pointedPlaces(answer.data.words, size);
    deps.log.info("pointing found", {
      words: places.length,
      places: places.filter((w) => w.place).length,
    });
    return places;
  } catch (error) {
    deps.log.warn("pointing not found", { error: error instanceof Error ? error.message : error });
    return [];
  }
}

/** What a first cut can look like: not as the brand's last videos, and with its types if it has. */
async function firstLook(
  deps: Pick<PlanCameraDeps, "brandType" | "brandLook" | "recentPlans">,
  edit: Edit,
): Promise<LookOffer> {
  const type = cameraTypeSchema.safeParse(edit.brandId ? await deps.brandType(edit.brandId) : null);
  const recent = (await deps.recentPlans(edit)).flatMap((data): CameraLook[] => {
    const plan = cameraPlanDocSchema.safeParse(data);
    return plan.success ? [cameraLookOf(plan.data)] : [];
  });
  const fixed = brandLookSchema.safeParse(edit.brandId ? await deps.brandLook(edit.brandId) : null);
  return {
    ...lookOffer(recent, type.success ? type.data : null),
    fixed: fixed.success ? fixed.data : null,
  };
}

/** The AI's four controls (within ±60) say the same as the operator's color. */
function sameBasicColor(ai: ColorSettings, operator: ColorSettings): boolean {
  const near = (n: number) => Math.max(-60, Math.min(60, n));
  return (["temperature", "saturation", "contrast", "brightness", "light"] as const).every(
    (key) => ai[key] === near(operator[key]),
  );
}

/** The color a first cut starts with: the brand's (ADR 0043, K3), if it has a valid one. */
export async function firstColor(
  deps: { brandColor(brandId: string): Promise<unknown> },
  brandId: string | null,
): Promise<ColorSettings | undefined> {
  if (!brandId) return undefined;
  const parsed = colorSchema.safeParse(await deps.brandColor(brandId));
  return parsed.success && !isNaturalColor(parsed.data) ? parsed.data : undefined;
}

// Starts the pg-boss worker of RAdev Studio: one queue per office of the video (ADR 0029,
// docs/ARCHITECTURE.md §14.1). `index.ts` runs it as a service; `cli.ts` runs it inside one command.

import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildBrandClaudeMd,
  createClaudeCodeProvider,
  createElevenLabsProvider,
  createOpenRouterProvider,
  createRouter,
  wavFromPcm,
} from "@radev/ai";
import {
  EDIT_JOBS,
  EDIT_QUEUE_OPTIONS,
  EDIT_STAGE_JOB,
  type EditFailure,
  type EditJob,
  type EditPlanJob,
  type EditPrepareJob,
  type EditPublishJob,
  type EditRenderJob,
  type EditReviewJob,
  type EditScriptJob,
  type EditTranscribeJob,
  type EditVoiceJob,
  editJobKey,
  formatsFor,
  type GuideDraftJob,
  madeVideoTopics,
  OFFICE_JOB,
  VIDEO_JOBS,
  VIDEO_QUEUE_OPTIONS,
  VIDEO_SWEEP_CRON,
  type VideoFramesJob,
  type VideoIdeasJob,
  type VideoOfficeJob,
  type VideoPinJob,
  type VideoRecordingJob,
  type VideoRecreationJob,
  videoOfficeKey,
  WORKING_STAGES,
  type WorkingStage,
} from "@radev/core";
import {
  activeGuidesFor,
  addEditDocument,
  addVideoDocument,
  completeEditJob,
  createDb,
  type Database,
  type EditDocumentOut,
  finishEditPublish,
  finishEditScript,
  finishGuideDraft,
  finishVideoIdeaRequest,
  getBrandById,
  getCurrentEditDocument,
  getCurrentVideoDocument,
  getDefaultVoice,
  getEdit,
  getVideo,
  getVoiceById,
  listAiRoutes,
  listBrandAssets,
  listChannelVideoDocs,
  listCurrentBrandDocuments,
  listEditAssets,
  listEditsToClean,
  listMediaFolder,
  listPillars,
  listRecentCameraPlans,
  listStuckEdits,
  listStuckVideos,
  listVideoDoneTopics,
  listVideoIdeaRequests,
  listVideos,
  markEditOriginalsDeleted,
  readMediaFile,
  recentScriptForms,
  recordEditFailure,
  recordUsageEvent,
  removeMediaFile,
  removeMediaFolder,
  resolveMediaPath,
  setEditAssetPrepared,
  setEditAssetProblem,
  startGuideDraft,
  startVideoIdeaRequest,
  statMediaFile,
  type Video,
  writeMediaFile,
} from "@radev/db";
import { brandVideoStyle } from "@radev/slides";
import {
  addToCatalog,
  cameraCatalogSchema,
  createCommonsClient,
  EDIT_MUSIC_BED,
  imagesDocSchema,
  LOOK_RECENT,
  lookFrameArgs,
  MUSIC_BED_RATE,
  musicBed,
  probeArgs,
  scriptSchema,
  videoFingerprint,
} from "@radev/video";
import { type JobWithMetadata, PgBoss } from "pg-boss";
import { createEditAi, createVideoAi } from "./ai";
import { createAiLock } from "./ai-lock";
import { planCameraEdit } from "./edits/camera";
import { renderCameraEdit } from "./edits/camera-render";
import { reviewCameraEdit } from "./edits/camera-review";
import { cleanApprovedEdits } from "./edits/cleanup";
import { planEdit } from "./edits/plan";
import { prepareEdit } from "./edits/prepare";
import { publishEdit } from "./edits/publish";
import { renderEdit } from "./edits/render";
import { writeEditScript } from "./edits/script";
import { transcribeEdit } from "./edits/transcribe";
import { voiceEdit } from "./edits/voice";
import { findFaces } from "./faces";
import { drawFrames } from "./frames";
import { draftGuide } from "./guide-draft";
import { proposeIdeas } from "./ideas";
import { decodeFileToPcm, decodeToPcm, fetchPage, runTool, shrinkImage, sizeOf } from "./io";
import { createLogger } from "./logger";
import { withCutOut } from "./matte";
import { measureSound } from "./measure-sound";
import type { Office, OfficeContext } from "./office";
import { createImagesOffice } from "./offices/images";
import { createPackageOffice } from "./offices/package";
import { createRenderOffice } from "./offices/render";
import { research } from "./offices/research";
import { createReviewOffice } from "./offices/review";
import { script } from "./offices/script";
import { createSourcesOffice } from "./offices/sources";
import { createVoiceOffice } from "./offices/voice";
import { pinImage } from "./pin";
import { listenToRecording } from "./recording";
import { addRecreation } from "./recreation";
import {
  probeVideo,
  remotionRenderer,
  renderCameraSound,
  renderCameraStills,
  renderEditCover,
  renderEdit as renderEditVideo,
  renderGraphicStills,
} from "./remotion";
import { runOffice } from "./runner";
import { dbStore } from "./store";
import { fillVoicePreviews } from "./voices";
import { listen, transcribe } from "./whisper";

/**
 * `createQueue` leaves a queue that already exists as it was created (pg-boss: ON CONFLICT DO
 * NOTHING): the options of the code are applied on every start, so a longer time limit gets there.
 */
async function ensureQueue(
  boss: PgBoss,
  name: string,
  options:
    | (typeof VIDEO_QUEUE_OPTIONS)[keyof typeof VIDEO_QUEUE_OPTIONS]
    | (typeof EDIT_QUEUE_OPTIONS)[keyof typeof EDIT_QUEUE_OPTIONS],
): Promise<void> {
  await boss.createQueue(name, options);
  await boss.updateQueue(name, options);
}

const log = createLogger({ service: "video-worker" });

export const SHUTDOWN_TIMEOUT_MS = 30_000;
/** Videos at a working stage untouched this long are queued again by the sweep. */
const STUCK_AFTER_MS = 15 * 60_000;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} no está definida. Revisá tu .env (ver .env.example).`);
  return value;
}

export type VideoWorker = {
  db: Database;
  /** Queues the job of an office (the same send the runner does after each office). */
  queue(job: VideoOfficeJob, delaySeconds: number): Promise<void>;
  /** Stops taking jobs, waits for the running one and closes the connections. */
  stop(): Promise<void>;
};

export async function startVideoWorker(): Promise<VideoWorker> {
  const connectionString = requireEnv("DATABASE_URL");
  const boss = new PgBoss({
    connectionString,
    // The same pg-boss schema as the social worker: its own queues (video.*), shared tables.
    schema: "pgboss",
    application_name: "radev-video-worker",
  });
  boss.on("error", (error) => log.error("pg-boss error", { error }));
  boss.on("warning", (warning) => log.warn("pg-boss warning", { ...warning }));
  await boss.start();

  const { db, pool } = createDb(connectionString);
  const router = createRouter({
    "claude-code": createClaudeCodeProvider(),
    openrouter: createOpenRouterProvider(),
  });
  const lock = createAiLock();
  // One render at a time on the server (2 cores): the documentaries' and the edits' (ADR 0037).
  const renderLock = createAiLock();
  const renderer: typeof remotionRenderer = {
    renderStills: (jobs) => remotionRenderer.renderStills(jobs),
    renderAll: (jobs, onProgress) =>
      renderLock.run(() => remotionRenderer.renderAll(jobs, onProgress)),
  };
  const ai = createVideoAi({ db, router, lock });
  const commons = createCommonsClient();
  const store = dbStore(db);

  const queue = async (job: VideoOfficeJob, delaySeconds: number) => {
    await boss.send(OFFICE_JOB[job.stage], job, {
      singletonKey: videoOfficeKey(job),
      startAfter: delaySeconds,
    });
  };

  const tts = createElevenLabsProvider();

  const makeContext = (video: Video): Omit<OfficeContext, "progress"> => ({
    video,
    log: log.child({ videoId: video.id, stage: video.stage }),
    ai,
    mediaDir: resolveMediaPath(`videos/${video.id}`) ?? `videos/${video.id}`,
    voice: async () => {
      const voice =
        (video.voiceId ? await getVoiceById(db, video.voiceId) : null) ??
        (await getDefaultVoice(db, "narrative", video.language));
      return voice ? { externalId: voice.externalId, name: voice.name, speed: voice.speed } : null;
    },
    document: async (kind) => (await getCurrentVideoDocument(db, video.id, kind))?.data ?? null,
    recentForms: () => recentScriptForms(db, { excludeVideoId: video.id }),
    recentVideos: async () =>
      (await listChannelVideoDocs(db, { brandId: video.brandId, excludeVideoId: video.id })).map(
        videoFingerprint,
      ),
    files: {
      write: (path, bytes) => writeMediaFile(`videos/${video.id}/${path}`, bytes),
      read: (path) => readMediaFile(`videos/${video.id}/${path}`),
    },
  });

  // All eight offices of the line (the operator's two desks are not offices).
  const offices: Partial<Record<WorkingStage, Office>> = {
    researching: research,
    checking_sources: createSourcesOffice({ fetchPage }),
    finding_images: createImagesOffice({ commons, shrink: shrinkImage, sizeOf }),
    scripting: script,
    checking_facts: createReviewOffice({ renderer: remotionRenderer }),
    packaging: createPackageOffice({ renderer: remotionRenderer }),
    rendering: createRenderOffice({ renderer, probe: probeVideo }),
    voicing: createVoiceOffice({ tts, decode: decodeToPcm, decodeFile: decodeFileToPcm }),
  };

  for (const stage of WORKING_STAGES) {
    const name = OFFICE_JOB[stage];
    const options = VIDEO_QUEUE_OPTIONS[name];
    await ensureQueue(boss, name, options);
    // One video at a time per office. The AI offices also share the lock (one `claude -p` at all).
    await boss.work(
      name,
      { batchSize: 1, includeMetadata: true },
      async ([job]: JobWithMetadata<VideoOfficeJob>[]) => {
        if (!job) return;
        const jobLog = log.child({ job: name, id: job.id, videoId: job.data.videoId });
        const outcome = await runOffice(
          {
            store,
            queue,
            offices,
            makeContext,
            now: () => new Date(),
            log: jobLog,
            lastTry: job.retryCount >= options.retryLimit,
          },
          job.data,
        );
        jobLog.info("office job finished", { outcome });
      },
    );
  }

  // The script desk's "add an image from Commons". Its result is the job's output.
  await ensureQueue(boss, VIDEO_JOBS.pin, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.pin]);
  await boss.work(VIDEO_JOBS.pin, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const data = job.data as VideoPinJob;
    const result = await pinImage(
      {
        getVideo: (id) => getVideo(db, id),
        images: async (id) => (await getCurrentVideoDocument(db, id, "images"))?.data ?? null,
        saveImages: async (id, doc) => {
          await addVideoDocument(db, {
            videoId: id,
            kind: "images",
            data: doc,
            origin: "operator",
          });
        },
        commons,
        shrink: shrinkImage,
        sizeOf,
        write: (id, path, bytes) => writeMediaFile(`videos/${id}/${path}`, bytes),
      },
      data,
    );
    log.info("pinned image", { videoId: data.videoId, ok: result.ok });
    return result;
  });

  // An image the operator made with AI for one scene (ADR 0036). Its result is the job's output.
  await ensureQueue(boss, VIDEO_JOBS.recreation, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.recreation]);
  await boss.work(VIDEO_JOBS.recreation, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const data = job.data as VideoRecreationJob;
    const result = await addRecreation(
      {
        getVideo: (id) => getVideo(db, id),
        images: async (id) => (await getCurrentVideoDocument(db, id, "images"))?.data ?? null,
        saveImages: async (id, doc) => {
          await addVideoDocument(db, {
            videoId: id,
            kind: "images",
            data: doc,
            origin: "operator",
          });
        },
        read: (id, path) => readMediaFile(`videos/${id}/${path}`),
        shrink: shrinkImage,
        sizeOf,
        write: (id, path, bytes) => writeMediaFile(`videos/${id}/${path}`, bytes),
      },
      data,
    );
    log.info("recreation added", { videoId: data.videoId, ok: result.ok });
    return result;
  });

  // The operator's own recording (ADR 0033).
  await ensureQueue(boss, VIDEO_JOBS.recording, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.recording]);
  await boss.work(VIDEO_JOBS.recording, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const data = job.data as VideoRecordingJob;
    const outcome = await listenToRecording(
      {
        read: (id, path) => readMediaFile(`videos/${id}/${path}`),
        write: (id, path, bytes) => writeMediaFile(`videos/${id}/${path}`, bytes),
        listen: (id, path) => {
          const absolute = resolveMediaPath(`videos/${id}/${path}`);
          if (!absolute) throw new Error("No encuentro el audio.");
          return listen(absolute);
        },
      },
      data,
    );
    log.info("recording listened", { videoId: data.videoId, outcome });
  });

  // The script desk's edits: the frames of the changed scenes are drawn again.
  await ensureQueue(boss, VIDEO_JOBS.frames, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.frames]);
  await boss.work(VIDEO_JOBS.frames, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const { videoId } = job.data as VideoFramesJob;
    const video = await getVideo(db, videoId);
    if (video?.stage !== "script_review") return;
    const script = scriptSchema.safeParse(
      (await getCurrentVideoDocument(db, videoId, "script"))?.data,
    );
    const images = imagesDocSchema.safeParse(
      (await getCurrentVideoDocument(db, videoId, "images"))?.data,
    );
    if (!script.success || !images.success) return;
    const folder = `videos/${videoId}`;
    const { drawn } = await drawFrames(
      {
        renderer: remotionRenderer,
        exists: async (path) => (await statMediaFile(`${folder}/${path}`)) !== undefined,
        mediaDir: resolveMediaPath(folder) ?? folder,
      },
      script.data,
      images.data.candidates,
      formatsFor(video),
      video.style,
    );
    log.info("frames drawn", { videoId, drawn });
  });

  // Edits with the operator's own footage (ADR 0037): measure the files and make their copies.
  const mediaPath = (path: string) => {
    const absolute = resolveMediaPath(path);
    if (!absolute) throw new Error(`Ruta de media inválida: ${path}`);
    return absolute;
  };
  const writeBed = async (path: string) => {
    if (await statMediaFile(path)) return;
    await writeMediaFile(path, wavFromPcm(musicBed(), MUSIC_BED_RATE));
  };
  const sendEditJob = (name: (typeof EDIT_JOBS)[keyof typeof EDIT_JOBS], data: EditJob) =>
    boss.send(name, data, { singletonKey: editJobKey(name, data) });
  const prepareOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.prepare];
  await ensureQueue(boss, EDIT_JOBS.prepare, prepareOptions);
  await boss.work(
    EDIT_JOBS.prepare,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditPrepareJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.prepare, id: job.id, editId: job.data.editId });
      try {
        const outcome = await prepareEdit(
          {
            getEdit: (id) => getEdit(db, id),
            listAssets: (id) => listEditAssets(db, id),
            setPrepared: (id, prepared) => setEditAssetPrepared(db, id, prepared),
            setProblem: (id, problem) => setEditAssetProblem(db, id, problem),
            complete: async (id) => {
              // The music made by code, so the editor plays what the render will (if none uploaded).
              await writeBed(`edits/${id}/${EDIT_MUSIC_BED}`).catch((error) =>
                jobLog.warn("music bed not written", { error }),
              );
              const outcome = await completeEditJob(db, id, []);
              // Next, the AI's first cut or, on camera, the transcript. If this send fails, the
              // sweep queues it.
              const next = outcome.ok ? EDIT_STAGE_JOB[outcome.to] : undefined;
              if (next) await sendEditJob(next, { editId: id });
              return outcome;
            },
            fail: (id, failure) => recordEditFailure(db, id, failure),
            clearUploads: (id) => removeMediaFolder(`edits/${id}/uploads`),
            addToCatalog: async (id, asset, shows) => {
              const doc = await getCurrentEditDocument(db, id, "catalog");
              const before = cameraCatalogSchema.safeParse(doc?.data);
              const catalog = before.success ? before.data : null;
              const seconds = asset.kind === "video" ? asset.seconds : null;
              const next = addToCatalog(
                catalog,
                { assetId: asset.id, ref: asset.ref, seconds },
                shows,
              );
              if (next === catalog) return;
              await addEditDocument(db, {
                editId: id,
                kind: "catalog",
                data: next,
                origin: "operator",
              });
            },
            absolute: mediaPath,
            ensureDir: async (path) => {
              await mkdir(mediaPath(path), { recursive: true });
            },
            ffmpeg: (args) => runTool("ffmpeg", args),
            findFaces: (path, video) =>
              findFaces(path, video, (args) => runTool("ffmpeg", args), jobLog),
            ffprobe: async (path) => JSON.parse(await runTool("ffprobe", probeArgs(path))),
            now: () => new Date(),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit prepare finished", { outcome });
      } catch (error) {
        // The last try leaves the failure on the edit, for «Reintentar» in the panel.
        const { assetId } = job.data;
        if (job.retryCount >= prepareOptions.retryLimit && assetId) {
          await setEditAssetProblem(db, assetId, "No se pudo preparar. Subilo de nuevo.");
        } else if (job.retryCount >= prepareOptions.retryLimit) {
          await recordEditFailure(db, job.data.editId, {
            stage: "preparing",
            message: "No se pudo preparar el material. Probá de nuevo.",
            retryable: true,
            at: new Date(),
          });
        }
        throw error;
      }
    },
  );

  // On-camera videos: what is said in the recording (ADR 0037, C1).
  const transcribeOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.transcribe];
  await ensureQueue(boss, EDIT_JOBS.transcribe, transcribeOptions);
  await boss.work(
    EDIT_JOBS.transcribe,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditTranscribeJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.transcribe, id: job.id, editId: job.data.editId });
      try {
        const outcome = await transcribeEdit(
          {
            getEdit: (id) => getEdit(db, id),
            listAssets: (id) => listEditAssets(db, id),
            currentTranscript: (id) => getCurrentEditDocument(db, id, "transcript"),
            transcribe,
            absolute: mediaPath,
            complete: async (id, documents) => {
              const outcome = await completeEditJob(db, id, documents);
              const next = outcome.ok ? EDIT_STAGE_JOB[outcome.to] : undefined;
              if (next) await sendEditJob(next, { editId: id });
              return outcome;
            },
            fail: (id, failure) => recordEditFailure(db, id, failure),
            now: () => new Date(),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit transcribe finished", { outcome });
      } catch (error) {
        if (job.retryCount >= transcribeOptions.retryLimit) {
          await recordEditFailure(db, job.data.editId, {
            stage: "transcribing",
            message: "No se pudo escuchar la grabación. Probá de nuevo.",
            retryable: true,
            at: new Date(),
          });
        }
        throw error;
      }
    },
  );

  // Topic ideas for a new video. They share the AI lock with the offices.
  const brandNotes = async (brandId: string) => {
    const brand = await getBrandById(db, brandId);
    if (!brand) return null;
    const [documents, pillars] = await Promise.all([
      listCurrentBrandDocuments(db, brand.id),
      listPillars(db, brand.id),
    ]);
    return buildBrandClaudeMd({
      name: brand.name,
      documents: Object.fromEntries(
        Object.entries(documents).flatMap(([kind, doc]) => (doc ? [[kind, doc.content]] : [])),
      ),
      pillars,
    });
  };
  const existingTopics = async () => {
    const [videos, done, requests] = await Promise.all([
      listVideos(db),
      listVideoDoneTopics(db),
      listVideoIdeaRequests(db),
    ]);
    // What is done goes first: the cut only drops old proposals.
    return [
      ...madeVideoTopics(videos),
      ...done.map((d) => d.topic),
      ...requests.flatMap((r) => r.ideas.map((idea) => idea.topic)),
    ].slice(0, 150);
  };
  await ensureQueue(boss, VIDEO_JOBS.ideas, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.ideas]);
  await boss.work(VIDEO_JOBS.ideas, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    await proposeIdeas(
      {
        start: (id) => startVideoIdeaRequest(db, id),
        finish: (id, outcome) => finishVideoIdeaRequest(db, id, outcome),
        routes: () => listAiRoutes(db),
        router,
        lock,
        brandNotes,
        existing: existingTopics,
        guides: (brandId) => activeGuidesFor(db, { work: "ideas", brandId }),
        log: log.child({ job: VIDEO_JOBS.ideas }),
      },
      job.data as VideoIdeasJob,
    );
  });

  // «Redactar como regla» (ADR 0041): one short request, answered in its own row.
  await ensureQueue(boss, VIDEO_JOBS.guideDraft, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.guideDraft]);
  await boss.work(VIDEO_JOBS.guideDraft, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    await draftGuide(
      {
        start: (id) => startGuideDraft(db, id),
        finish: (id, outcome, usage) => finishGuideDraft(db, id, outcome, usage),
        routes: () => listAiRoutes(db),
        router,
        lock,
        log: log.child({ job: VIDEO_JOBS.guideDraft }),
      },
      job.data as GuideDraftJob,
    );
  });

  const brandStyle = async (brandId: string) => {
    const brand = await getBrandById(db, brandId);
    if (!brand) return null;
    return brandVideoStyle({ ...brand, assets: await listBrandAssets(db, brandId) });
  };

  // The AI's cut of an edit and its check (ADR 0037). They share the AI lock with the offices.
  const editAi = createEditAi({ db, router, lock });
  const planOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.plan];
  await ensureQueue(boss, EDIT_JOBS.plan, planOptions);
  await boss.work(
    EDIT_JOBS.plan,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditPlanJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.plan, id: job.id, editId: job.data.editId });
      try {
        const shared = {
          getEdit: (id: string) => getEdit(db, id),
          listAssets: (id: string) => listEditAssets(db, id),
          ai: editAi,
          complete: (id: string, documents: EditDocumentOut[]) =>
            completeEditJob(db, id, documents),
          fail: (id: string, failure: EditFailure) => recordEditFailure(db, id, failure),
          absolute: mediaPath,
          readFile: (path: string) => readFile(path),
          brandColor: async (id: string) => (await getBrandById(db, id))?.footageColor ?? null,
          brandClosing: async (id: string) => (await getBrandById(db, id))?.videoClosing ?? null,
          brandType: async (id: string) => (await getBrandById(db, id))?.videoType ?? null,
          brandLook: async (id: string) => (await getBrandById(db, id))?.videoLook ?? null,
          now: () => new Date(),
          log: jobLog,
        };
        // An on-camera video is cut by what is said; the rest, from its takes.
        const onCamera = (await getEdit(db, job.data.editId))?.kind === "camera";
        const outcome = onCamera
          ? await planCameraEdit(
              {
                ...shared,
                currentDocument: (id, kind) => getCurrentEditDocument(db, id, kind),
                saveDocument: (id, document) => addEditDocument(db, { editId: id, ...document }),
                recentPlans: (edit) => listRecentCameraPlans(db, edit, LOOK_RECENT),
                brandStyle,
                drawGraphic: async (props, frames) => {
                  // It has no files: an empty folder is its whole world.
                  const publicDir = await mkdtemp(join(tmpdir(), "edit-graphic-"));
                  try {
                    return await renderLock.run(() =>
                      renderGraphicStills({ props, publicDir, frames }),
                    );
                  } finally {
                    await rm(publicDir, { recursive: true, force: true });
                  }
                },
                frameAt: async (path, second) => {
                  const dir = await mkdtemp(join(tmpdir(), "edit-look-"));
                  try {
                    const file = join(dir, "frame.jpg");
                    await runTool("ffmpeg", lookFrameArgs(path, second, file));
                    return await readFile(file);
                  } finally {
                    await rm(dir, { recursive: true, force: true });
                  }
                },
              },
              job.data,
            )
          : await planEdit(
              {
                ...shared,
                currentPlan: (id) => getCurrentEditDocument(db, id, "plan"),
                brandNotes,
                ffmpeg: (args) => runTool("ffmpeg", args),
                tempDir: async () => {
                  const path = await mkdtemp(join(tmpdir(), "edit-check-"));
                  return { path, remove: () => rm(path, { recursive: true, force: true }) };
                },
              },
              job.data,
            );
        jobLog.info("edit plan finished", { outcome });
        // On camera, the cut goes to the check (ADR 0051). A lost send is the sweep's.
        if (onCamera && outcome === "planned") {
          await sendEditJob(EDIT_JOBS.review, { editId: job.data.editId });
        }
      } catch (error) {
        if (job.retryCount >= planOptions.retryLimit) {
          await recordEditFailure(db, job.data.editId, {
            stage: "planning",
            message: "No se pudo armar el corte. Probá de nuevo.",
            retryable: true,
            at: new Date(),
          });
        }
        throw error;
      }
    },
  );

  // The check of a cut on camera (ADR 0051): image and sound, and back to the cut if it is serious.
  const reviewOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.review];
  await ensureQueue(boss, EDIT_JOBS.review, reviewOptions);
  await boss.work(
    EDIT_JOBS.review,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditReviewJob>[]) => {
      if (!job) return;
      const { editId } = job.data;
      const jobLog = log.child({ job: EDIT_JOBS.review, id: job.id, editId });
      try {
        const outcome = await reviewCameraEdit(
          {
            getEdit: (id) => getEdit(db, id),
            currentDocument: (id, kind) => getCurrentEditDocument(db, id, kind),
            currentReview: (id) => getCurrentEditDocument(db, id, "check"),
            listAssets: (id) => listEditAssets(db, id),
            brand: brandStyle,
            exists: async (path) => (await statMediaFile(path)) !== undefined,
            copy: async (from, to) => {
              const bytes = await readMediaFile(from);
              if (!bytes) throw new Error(`No está el archivo ${from}.`);
              await writeMediaFile(to, bytes);
            },
            write: (path, bytes) => writeMediaFile(path, bytes),
            read: (path) => readFile(mediaPath(path)),
            removeFolder: (path) => removeMediaFolder(path),
            withCutOut: (work) => renderLock.run(() => withCutOut(work, jobLog)),
            makeDir: async (path) => {
              await mkdir(mediaPath(path), { recursive: true });
            },
            absolute: mediaPath,
            ffmpeg: (args) => runTool("ffmpeg", args),
            ai: editAi,
            stills: (props, publicDir, frames) =>
              renderLock.run(() => renderCameraStills({ props, publicDir, frames })),
            sound: async (props, publicDir) => {
              const dir = await mkdtemp(join(tmpdir(), "edit-sound-"));
              try {
                const wav = join(dir, "mix.wav");
                await renderLock.run(() => renderCameraSound({ props, publicDir, outFile: wav }));
                return await measureSound(wav, (path) => listen(path), jobLog);
              } finally {
                await rm(dir, { recursive: true, force: true });
              }
            },
            finish: (id, document, event) => completeEditJob(db, id, [document], { event }),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit review finished", { outcome });
        if (outcome === "back") await sendEditJob(EDIT_JOBS.plan, { editId });
      } catch (error) {
        if (job.retryCount >= reviewOptions.retryLimit) {
          await recordEditFailure(db, editId, {
            stage: "checking",
            message: "No se pudo chequear el corte. Reintentá o abrilo en el editor.",
            retryable: true,
            at: new Date(),
          });
        }
        throw error;
      }
    },
  );

  // «Guion para grabar» (ADR 0044): on camera, before recording. A failure on the last try is left
  // on the request, for the operator to read and ask again.
  const scriptOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.script];
  await ensureQueue(boss, EDIT_JOBS.script, scriptOptions);
  await boss.work(
    EDIT_JOBS.script,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditScriptJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.script, id: job.id, editId: job.data.editId });
      try {
        const outcome = await writeEditScript(
          {
            getEdit: (id) => getEdit(db, id),
            currentScript: (id) => getCurrentEditDocument(db, id, "script"),
            brandNotes,
            ai: editAi,
            finish: (id, at, result) => finishEditScript(db, id, at, result),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit script finished", { outcome });
      } catch (error) {
        if (job.retryCount >= scriptOptions.retryLimit) {
          await finishEditScript(db, job.data.editId, job.data.at, {
            ok: false,
            message: "No se pudo escribir el guion. Probá de nuevo.",
          });
        }
        throw error;
      }
    },
  );

  // «Generar voz» of an edit (ADR 0037, E6): ElevenLabs, or Whisper on the client's recording.
  const voiceOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.voice];
  await ensureQueue(boss, EDIT_JOBS.voice, voiceOptions);
  await boss.work(
    EDIT_JOBS.voice,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditVoiceJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.voice, id: job.id, editId: job.data.editId });
      try {
        const outcome = await voiceEdit(
          {
            getEdit: (id) => getEdit(db, id),
            currentPlan: (id) => getCurrentEditDocument(db, id, "plan"),
            currentVoice: (id) => getCurrentEditDocument(db, id, "voice"),
            listAssets: (id) => listEditAssets(db, id),
            voice: async (edit) => {
              const voice =
                (edit.voiceId ? await getVoiceById(db, edit.voiceId) : null) ??
                (await getDefaultVoice(db, "commercial"));
              return voice ? { externalId: voice.externalId, speed: voice.speed } : null;
            },
            tts,
            decode: decodeToPcm,
            decodeFile: decodeFileToPcm,
            listen,
            readFile: (path) => readMediaFile(path),
            writeFile: (path, bytes) => writeMediaFile(path, bytes),
            absolute: mediaPath,
            complete: (id, documents) => completeEditJob(db, id, documents),
            recordTts: async (editId, usage) => {
              await recordUsageEvent(db, {
                videoId: null,
                editId,
                kind: "tts",
                quantity: usage.characters,
                unit: "characters",
                durationMs: usage.durationMs,
                data: usage.quota ? { quota: usage.quota } : null,
              });
            },
            fail: (id, failure) => recordEditFailure(db, id, failure),
            takeId: () => Date.now().toString(36),
            now: () => new Date(),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit voice finished", { outcome });
      } catch (error) {
        // No retry by itself (it could pay twice): the failure waits for «Reintentar».
        await recordEditFailure(db, job.data.editId, {
          stage: "voicing",
          message: "No se pudo hacer la voz. Probá de nuevo.",
          retryable: true,
          at: new Date(),
        });
        throw error;
      }
    },
  );

  // The kit to publish an approved edit (ADR 0045): its text or its cover. A failure on the last
  // try is left on the request, for the operator to read and ask again.
  const publishOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.publish];
  await ensureQueue(boss, EDIT_JOBS.publish, publishOptions);
  await boss.work(
    EDIT_JOBS.publish,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditPublishJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.publish, id: job.id, editId: job.data.editId });
      try {
        const outcome = await publishEdit(
          {
            getEdit: (id) => getEdit(db, id),
            currentDocument: (id, kind) => getCurrentEditDocument(db, id, kind),
            listAssets: (id) => listEditAssets(db, id),
            brandNotes,
            brandData: async (id) => {
              const { pricing, cases } = await listCurrentBrandDocuments(db, id);
              return [pricing, cases].map((doc) => doc?.content ?? "").join("\n");
            },
            brand: brandStyle,
            ai: editAi,
            exists: async (path) => (await statMediaFile(path)) !== undefined,
            remove: (path) => removeMediaFile(path),
            absolute: mediaPath,
            draw: (props, second, publicDir, outFile) =>
              renderLock.run(() => renderEditCover({ props, second, publicDir, outFile })),
            finish: (id, at, result) => finishEditPublish(db, id, at, result),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit publish finished", { outcome });
      } catch (error) {
        if (job.retryCount >= publishOptions.retryLimit) {
          await finishEditPublish(db, job.data.editId, job.data.at, {
            ok: false,
            message: "No se pudo terminar el pedido. Probá de nuevo.",
          });
        }
        throw error;
      }
    },
  );

  // «Exportar» of an edit (ADR 0037, E7): the final MP4, one render at a time.
  const renderOptions = EDIT_QUEUE_OPTIONS[EDIT_JOBS.render];
  await ensureQueue(boss, EDIT_JOBS.render, renderOptions);
  await boss.work(
    EDIT_JOBS.render,
    { batchSize: 1, includeMetadata: true },
    async ([job]: JobWithMetadata<EditRenderJob>[]) => {
      if (!job) return;
      const jobLog = log.child({ job: EDIT_JOBS.render, id: job.id, editId: job.data.editId });
      try {
        const common = {
          getEdit: (id: string) => getEdit(db, id),
          listAssets: (id: string) => listEditAssets(db, id),
          brand: brandStyle,
          exists: async (path: string) => (await statMediaFile(path)) !== undefined,
          copy: async (from: string, to: string) => {
            const bytes = await readMediaFile(from);
            if (!bytes) throw new Error(`No está el archivo ${from}.`);
            await writeMediaFile(to, bytes);
          },
          remove: (path: string) => removeMediaFile(path),
          absolute: mediaPath,
          ffmpeg: (args: readonly string[]) => runTool("ffmpeg", args),
          probe: probeVideo,
          complete: (id: string, documents: EditDocumentOut[]) =>
            completeEditJob(db, id, documents),
          recordRender: async (editId: string, seconds: number) => {
            await recordUsageEvent(db, {
              videoId: null,
              editId,
              kind: "render",
              quantity: seconds,
              unit: "seconds",
            });
          },
          fail: (id: string, failure: EditFailure) => recordEditFailure(db, id, failure),
          now: () => new Date(),
          log: jobLog,
        };
        // An on-camera video has its own composition and its own sound (C4c).
        const onCamera = (await getEdit(db, job.data.editId))?.kind === "camera";
        const outcome = onCamera
          ? await renderCameraEdit(
              {
                ...common,
                currentDocument: (id, kind) => getCurrentEditDocument(db, id, kind),
                write: (path, bytes) => writeMediaFile(path, bytes),
                read: (path) => readFile(mediaPath(path)),
                removeFolder: (path) => removeMediaFolder(path),
                // Heavy like a render: never both at once on the server's two cores.
                withCutOut: (work) => renderLock.run(() => withCutOut(work, jobLog)),
                makeDir: async (path) => {
                  await mkdir(mediaPath(path), { recursive: true });
                },
                render: (props, publicDir, outFile) =>
                  renderLock.run(() =>
                    renderEditVideo({ composition: "camera", props, publicDir, outFile }),
                  ),
                renderBeforeAfter: (props, publicDir, outFile) =>
                  renderLock.run(() =>
                    renderEditVideo({ composition: "before-after", props, publicDir, outFile }),
                  ),
              },
              job.data,
            )
          : await renderEdit(
              {
                ...common,
                currentPlan: (id) => getCurrentEditDocument(db, id, "plan"),
                currentVoice: (id) => getCurrentEditDocument(db, id, "voice"),
                writeBed,
                render: (props, publicDir, outFile) =>
                  renderLock.run(() =>
                    renderEditVideo({ composition: "edit", props, publicDir, outFile }),
                  ),
              },
              job.data,
            );
        jobLog.info("edit render finished", { outcome });
      } catch (error) {
        if (job.retryCount >= renderOptions.retryLimit) {
          await recordEditFailure(db, job.data.editId, {
            stage: "rendering",
            message: "No se pudo renderizar el video. Probá de nuevo.",
            retryable: true,
            at: new Date(),
          });
        }
        throw error;
      }
    },
  );

  // The sweep: a video at a working stage with no activity for a while lost its job (the send after
  // the commit failed, or the process was killed): queue it again. Doing it twice is harmless.
  await ensureQueue(boss, VIDEO_JOBS.sweep, VIDEO_QUEUE_OPTIONS[VIDEO_JOBS.sweep]);
  await boss.schedule(VIDEO_JOBS.sweep, VIDEO_SWEEP_CRON);
  await boss.work(VIDEO_JOBS.sweep, { batchSize: 1 }, async () => {
    const stuck = await listStuckVideos(db, new Date(Date.now() - STUCK_AFTER_MS));
    for (const video of stuck) {
      if (video.stage in OFFICE_JOB) {
        await queue({ videoId: video.id, stage: video.stage as WorkingStage, limitAttempt: 0 }, 0);
      }
    }
    if (stuck.length > 0) log.info("sweep queued videos again", { count: stuck.length });
    const stuckEdits = await listStuckEdits(db, new Date(Date.now() - STUCK_AFTER_MS));
    for (const edit of stuckEdits) {
      const name = EDIT_STAGE_JOB[edit.stage];
      if (name) await sendEditJob(name, { editId: edit.id });
    }
    if (stuckEdits.length > 0) log.info("sweep queued edits again", { count: stuckEdits.length });
    // Approved 7 days ago: the material goes, the final video stays (ADR 0037).
    await cleanApprovedEdits({
      listDue: (before) => listEditsToClean(db, before),
      markDeleted: (id) => markEditOriginalsDeleted(db, id),
      list: (path) => listMediaFolder(path),
      remove: (path) => removeMediaFolder(path),
      now: () => new Date(),
      log,
    });
  });

  void fillVoicePreviews(db, tts, log).catch((error) =>
    log.warn("voice samples not saved", { error }),
  );

  log.info("video-worker started", { offices: Object.keys(offices) });

  return {
    db,
    queue,
    stop: async () => {
      await boss.stop({ graceful: true, timeout: SHUTDOWN_TIMEOUT_MS });
      await pool.end();
    },
  };
}

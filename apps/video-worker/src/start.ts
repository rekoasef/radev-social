// Starts the pg-boss worker of RAdev Studio: one queue per office of the video (ADR 0029,
// docs/ARCHITECTURE.md §14.1). `index.ts` runs it as a service; `cli.ts` runs it inside one command.

import { mkdir } from "node:fs/promises";
import {
  buildBrandClaudeMd,
  createClaudeCodeProvider,
  createElevenLabsProvider,
  createOpenRouterProvider,
  createRouter,
} from "@radev/ai";
import {
  EDIT_JOBS,
  EDIT_QUEUE_OPTIONS,
  type EditPrepareJob,
  editPrepareKey,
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
  addVideoDocument,
  completeEditJob,
  createDb,
  type Database,
  finishVideoIdeaRequest,
  getBrandById,
  getCurrentVideoDocument,
  getDefaultVoice,
  getEdit,
  getVideo,
  getVoiceById,
  listAiRoutes,
  listCurrentBrandDocuments,
  listEditAssets,
  listPillars,
  listStuckEdits,
  listStuckVideos,
  listVideoDoneTopics,
  listVideoIdeaRequests,
  listVideos,
  readMediaFile,
  recentScriptForms,
  recordEditFailure,
  removeMediaFolder,
  resolveMediaPath,
  setEditAssetPrepared,
  setEditAssetProblem,
  startVideoIdeaRequest,
  statMediaFile,
  type Video,
  writeMediaFile,
} from "@radev/db";
import { createCommonsClient, imagesDocSchema, probeArgs, scriptSchema } from "@radev/video";
import { type JobWithMetadata, PgBoss } from "pg-boss";
import { createVideoAi } from "./ai";
import { createAiLock } from "./ai-lock";
import { prepareEdit } from "./edits/prepare";
import { drawFrames } from "./frames";
import { proposeIdeas } from "./ideas";
import { decodeFileToPcm, decodeToPcm, fetchPage, runTool, shrinkImage, sizeOf } from "./io";
import { createLogger } from "./logger";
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
import { probeVideo, remotionRenderer } from "./remotion";
import { runOffice } from "./runner";
import { dbStore } from "./store";
import { fillVoicePreviews } from "./voices";
import { listen } from "./whisper";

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
    rendering: createRenderOffice({ renderer: remotionRenderer, probe: probeVideo }),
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
    );
    log.info("frames drawn", { videoId, drawn });
  });

  // Edits with the operator's own footage (ADR 0037): measure the files and make their copies.
  const mediaPath = (path: string) => {
    const absolute = resolveMediaPath(path);
    if (!absolute) throw new Error(`Ruta de media inválida: ${path}`);
    return absolute;
  };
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
            complete: (id) => completeEditJob(db, id, []),
            fail: (id, failure) => recordEditFailure(db, id, failure),
            clearUploads: (id) => removeMediaFolder(`edits/${id}/uploads`),
            absolute: mediaPath,
            ensureDir: async (path) => {
              await mkdir(mediaPath(path), { recursive: true });
            },
            ffmpeg: (args) => runTool("ffmpeg", args),
            ffprobe: async (path) => JSON.parse(await runTool("ffprobe", probeArgs(path))),
            now: () => new Date(),
            log: jobLog,
          },
          job.data,
        );
        jobLog.info("edit prepare finished", { outcome });
      } catch (error) {
        // The last try leaves the failure on the edit, for «Reintentar» in the panel.
        if (job.retryCount >= prepareOptions.retryLimit) {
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
        log: log.child({ job: VIDEO_JOBS.ideas }),
      },
      job.data as VideoIdeasJob,
    );
  });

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
      const data: EditPrepareJob = { editId: edit.id };
      await boss.send(EDIT_JOBS.prepare, data, { singletonKey: editPrepareKey(data) });
    }
    if (stuckEdits.length > 0) log.info("sweep queued edits again", { count: stuckEdits.length });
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

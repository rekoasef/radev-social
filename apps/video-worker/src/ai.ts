import type { AIError, Router, TaskImage } from "@radev/ai";
import { type AiTask, type GuideWork, resolveAiRoute } from "@radev/core";
import {
  activeGuidesFor,
  type Database,
  type Edit,
  listAiRoutes,
  type NewGenerationRun,
  recordGenerationRun,
  setRunCheckProblems,
  type Video,
} from "@radev/db";
import { withGuides } from "@radev/video";
import type { z } from "zod";
import type { AiLock } from "./ai-lock";

// What an office asks of the AI: one call through the task's route (principal, then fallback), one
// `generation_runs` row per attempt (with the video and, if it has one, its brand), and the lock so
// only one `claude -p` runs at a time.

export type AiRequest<T> = {
  task: AiTask;
  prompt: string;
  files: Record<string, string>;
  schema: z.ZodType<T>;
  images?: readonly TaskImage[];
  tools?: readonly string[];
  effort?: "low" | "medium" | "high";
  maxTurns?: number;
  timeoutMs?: number;
  /**
   * The work this request does, when the operator's guides of that work should be read (ADR
   * 0041): the active ones, for every brand or for this one, go after its CLAUDE.md.
   */
  guides?: GuideWork;
};

export type AiAnswer<T> = { ok: true; data: T; runId: string } | { ok: false; error: AIError };

export type VideoAi = {
  run<T>(video: Pick<Video, "id" | "brandId">, request: AiRequest<T>): Promise<AiAnswer<T>>;
  /** The answer of this run did not pass the office's checks (kept for its history). */
  reject(runId: string, problems: string[]): Promise<void>;
};

export function createVideoAi(deps: { db: Database; router: Router; lock: AiLock }): VideoAi {
  return {
    reject: (runId, problems) => setRunCheckProblems(deps.db, runId, problems),
    run: (video, request) =>
      runOwned(deps, { brandId: video.brandId, videoId: video.id, editId: null }, request),
  };
}

/** The same for an edit with the operator's footage (ADR 0037): its runs carry the edit. */
export type EditAi = {
  run<T>(edit: Pick<Edit, "id" | "brandId">, request: AiRequest<T>): Promise<AiAnswer<T>>;
  reject(runId: string, problems: string[]): Promise<void>;
};

export function createEditAi(deps: { db: Database; router: Router; lock: AiLock }): EditAi {
  return {
    reject: (runId, problems) => setRunCheckProblems(deps.db, runId, problems),
    run: (edit, request) =>
      runOwned(deps, { brandId: edit.brandId, videoId: null, editId: edit.id }, request),
  };
}

type Owner = { brandId: string | null; videoId: string | null; editId: string | null };

function runOwned<T>(
  deps: { db: Database; router: Router; lock: AiLock },
  owner: Owner,
  request: AiRequest<T>,
): Promise<AiAnswer<T>> {
  return deps.lock.run(async (): Promise<AiAnswer<T>> => {
    const routes = await listAiRoutes(deps.db);
    // A video or edit without a brand uses the global route: an empty id never matches a brand's.
    const route = resolveAiRoute(routes, request.task, owner.brandId ?? "");
    if (!route) {
      return {
        ok: false,
        error: {
          kind: "provider_error",
          message: `No hay una ruta de IA para la tarea ${request.task} (Ajustes → Ruteo de IA).`,
          retryable: false,
        },
      };
    }
    const guides = request.guides
      ? await activeGuidesFor(deps.db, { work: request.guides, brandId: owner.brandId })
      : [];
    const files =
      guides.length > 0
        ? {
            ...request.files,
            // Only the cut on camera answers with doubts, which the panel shows.
            "CLAUDE.md": withGuides(request.files["CLAUDE.md"] ?? "", guides, {
              doubts: request.guides === "camera",
            }),
          }
        : request.files;
    const routed = await deps.router.generate(route, {
      task: request.task,
      brandId: owner.brandId ?? (owner.videoId ? `video:${owner.videoId}` : `edit:${owner.editId}`),
      prompt: request.prompt,
      files,
      schema: request.schema,
      images: request.images,
      tools: request.tools,
      effort: request.effort,
      maxTurns: request.maxTurns,
      timeoutMs: request.timeoutMs,
    });
    // Every attempt is recorded (the usage is what the panel reports per office).
    let okRunId: string | null = null;
    for (const attempt of routed.attempts) {
      const { result, target, role } = attempt;
      const usage = result.usage;
      const row: NewGenerationRun = {
        brandId: owner.brandId,
        videoId: owner.videoId,
        editId: owner.editId,
        task: request.task,
        role,
        provider: target.provider,
        model: usage?.model ?? target.model,
        status: result.ok ? "succeeded" : "failed",
        errorKind: result.ok ? null : result.error.kind,
        error: result.ok ? null : result.error.message.slice(0, 2000),
        inputTokens: usage?.inputTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        costUsd: usage?.costUsd ?? null,
        durationMs: usage?.durationMs ?? null,
        numTurns: usage?.numTurns ?? null,
        sessionId: usage?.sessionId ?? null,
        guides: request.guides ? guides.map((g) => ({ id: g.id, version: g.version })) : null,
      };
      const id = await recordGenerationRun(deps.db, row);
      if (result.ok && okRunId === null) okRunId = id;
    }
    if (routed.result.ok && okRunId) {
      return { ok: true, data: routed.result.data, runId: okRunId };
    }
    return {
      ok: false,
      error: routed.result.ok
        ? { kind: "provider_error", message: "Respuesta sin registrar.", retryable: true }
        : routed.result.error,
    };
  });
}

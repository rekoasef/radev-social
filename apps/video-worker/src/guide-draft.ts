import type { Router } from "@radev/ai";
import { type AiRoute, type GuideDraftJob, resolveAiRoute } from "@radev/core";
import type { GuideDraft, GuideDraftOutcome, VideoIdeaUsage } from "@radev/db";
import {
  checkGuideDraft,
  GUIDE_DRAFT_PROMPT,
  guideDraftRules,
  guideDraftSchema,
  tidyGuideDraft,
} from "@radev/video";
import type { AiLock } from "./ai-lock";
import { addUsage } from "./ideas";
import type { Logger } from "./logger";

// «Redactar como regla» (ADR 0041, P2): the operator's request, written as a guide. The row holds
// what was asked and the answer; no guide is saved here.

export type GuideDraftDeps = {
  start(id: string): Promise<GuideDraft | undefined>;
  finish(id: string, outcome: GuideDraftOutcome, usage: VideoIdeaUsage): Promise<void>;
  routes(): Promise<AiRoute[]>;
  router: Pick<Router, "generate">;
  lock: AiLock;
  log: Pick<Logger, "info" | "warn">;
};

const TASK = "guide.draft";

export async function draftGuide(
  deps: GuideDraftDeps,
  job: GuideDraftJob,
): Promise<"skipped" | "succeeded" | "failed"> {
  const draft = await deps.start(job.draftId);
  if (!draft) return "skipped";
  const usage: VideoIdeaUsage = {
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: null,
    durationMs: null,
  };
  const fail = async (error: string) => {
    deps.log.warn("guide not drafted", { draftId: draft.id, error });
    await deps.finish(draft.id, { ok: false, error: error.slice(0, 1000) }, usage);
    return "failed" as const;
  };

  const route = resolveAiRoute(await deps.routes(), TASK, draft.brandId ?? "");
  if (!route) return fail(`No hay una ruta de IA para ${TASK} (Ajustes → Ruteo de IA).`);

  let problems: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const correction =
      problems.length > 0
        ? `\nTu respuesta anterior tenía estos problemas:\n${problems.map((p) => `- ${p}`).join("\n")}`
        : "";
    const routed = await deps.lock.run(() =>
      deps.router.generate(route, {
        task: TASK,
        brandId: draft.brandId ?? "guides",
        prompt: GUIDE_DRAFT_PROMPT + correction,
        files: { "CLAUDE.md": guideDraftRules(draft.work), "pedido.txt": draft.request },
        schema: guideDraftSchema,
        effort: "low",
        maxTurns: 3,
        timeoutMs: 3 * 60_000,
      }),
    );
    for (const { result, target } of routed.attempts) addUsage(usage, result, target.model);
    if (!routed.result.ok) {
      const { error } = routed.result;
      if (error.kind !== "validation") return fail(error.message);
      problems = error.issues;
      continue;
    }
    const text = tidyGuideDraft(routed.result.data);
    problems = checkGuideDraft(text, draft.request);
    if (problems.length > 0) continue;
    await deps.finish(draft.id, { ok: true, ...text }, usage);
    deps.log.info("guide drafted", { draftId: draft.id, work: draft.work, ...usage });
    return "succeeded";
  }
  return fail(`La IA no logró redactarla bien: ${problems.slice(0, 2).join(" ")}`);
}

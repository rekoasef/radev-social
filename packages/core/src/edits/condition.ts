import { pauseEnded } from "../videos/condition";
import type { PauseReason } from "../videos/constants";
import { EDIT_REVIEW_STAGES, EDIT_WORKING_STAGES, type EditStage } from "./constants";

// Pause and failure of an edit, as with the documentaries (../videos/condition.ts): a condition,
// not a stage. They never move the edit nor delete a document.

export type EditFailure = {
  /** The stage whose job failed. */
  stage: EditStage;
  message: string;
  /** Whether trying again can work (a limit or a network error) or the operator has to step in. */
  retryable: boolean;
  at: Date;
};

export type EditCondition = {
  pausedAt: Date | null;
  pauseReason: PauseReason | null;
  /** When a `provider_limit` pause ends by itself. */
  resumeAt: Date | null;
  failure: EditFailure | null;
};

export const isEditWorkingStage = (stage: EditStage): boolean =>
  (EDIT_WORKING_STAGES as readonly EditStage[]).includes(stage);

export const isEditReviewStage = (stage: EditStage): boolean =>
  (EDIT_REVIEW_STAGES as readonly EditStage[]).includes(stage);

/**
 * Whether a job may work on an edit right now: the stage is a job's, nothing is paused (or a limit
 * pause already ended) and the last try did not fail.
 */
export function canRunEditJob(stage: EditStage, condition: EditCondition, now: Date): boolean {
  if (!isEditWorkingStage(stage) || condition.failure !== null) return false;
  return condition.pausedAt === null || pauseEnded(condition, now);
}

/** Whether the stage may change: a paused edit does not advance (it can still be discarded). */
export function canAdvanceEdit(
  condition: EditCondition,
  event: string,
  now: Date,
): { ok: true } | { ok: false; reason: string } {
  const paused = condition.pausedAt !== null && !pauseEnded(condition, now);
  if (paused && event !== "archive") {
    return { ok: false, reason: "La edición está pausada: reanudala antes de seguir." };
  }
  return { ok: true };
}

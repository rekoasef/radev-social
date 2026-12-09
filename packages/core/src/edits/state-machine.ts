import { EDIT_WORKING_STAGES, type EditStage, type EditWorkingStage } from "./constants";

// The only way an edit's stage changes (CLAUDE.md, rule 2; ADR 0037). packages/db applies it in a
// transaction; nothing else writes `edits.stage`. Pause and failure are a separate condition
// (./condition.ts), not stages. Nothing is voiced or rendered before the operator OKs the plan.

type Transition = {
  from: readonly EditStage[];
  /** `null`: depends on the stage (`jobDone`, see EDIT_JOB_NEXT). */
  to: EditStage | null;
  /** The operator's note is required: it tells the AI what to change. */
  needsNote?: boolean;
  /** Spanish, for errors shown to the operator. */
  label: string;
};

/** Where each working stage leads when its job finishes. */
export const EDIT_JOB_NEXT = {
  preparing: "planning",
  planning: "plan_review",
  voicing: "rendering",
  rendering: "in_review",
} as const satisfies Record<EditWorkingStage, EditStage>;

export const EDIT_TRANSITIONS = {
  /** The operator finished uploading: the worker prepares the material, then the AI plans. */
  uploaded: { from: ["uploading"], to: "preparing", label: "terminar de subir el material" },
  /** The job working on the current stage finished: on to the next one. */
  jobDone: { from: EDIT_WORKING_STAGES, to: null, label: "terminar el trabajo" },
  /** The AI makes the plan again following the operator's note. */
  requestPlanChanges: {
    from: ["plan_review"],
    to: "planning",
    needsNote: true,
    label: "pedir cambios al plan",
  },
  /** The operator edited the plan by hand (a new version). The stage does not change. */
  editPlan: { from: ["plan_review"], to: "plan_review", label: "editar el plan" },
  /** The OK: only now the voice is paid for and the video rendered. */
  approvePlan: { from: ["plan_review"], to: "voicing", label: "aprobar el plan" },
  /** More material: back to uploading, then it is prepared and planned again. */
  addMaterial: {
    from: ["plan_review", "in_review"],
    to: "uploading",
    label: "sumar material",
  },
  /** The video is good: ready to download. */
  approveVideo: { from: ["in_review"], to: "approved", label: "aprobar el video" },
  /** Corrected by hand and some text of the voice changed: voice again, then render. */
  correctWithVoice: { from: ["in_review"], to: "voicing", label: "corregir el video" },
  /** Corrected by hand, the voice is the same (order, takes, music): only render again. */
  correctPicture: { from: ["in_review"], to: "rendering", label: "corregir el video" },
  /** Asked the AI for a correction: it plans again and the operator OKs the new plan. */
  askAiCorrection: {
    from: ["in_review"],
    to: "planning",
    needsNote: true,
    label: "pedirle una corrección a la IA",
  },
  /** An approved video that needs another look (its approval is lost). */
  reopen: { from: ["approved"], to: "in_review", label: "volver a revisar" },
  archive: {
    from: [
      "uploading",
      "preparing",
      "planning",
      "plan_review",
      "voicing",
      "rendering",
      "in_review",
      "approved",
    ],
    to: "archived",
    label: "descartar",
  },
} as const satisfies Record<string, Transition>;

export type EditEvent = keyof typeof EDIT_TRANSITIONS;
export const EDIT_EVENTS = Object.keys(EDIT_TRANSITIONS) as EditEvent[];

export type EditTransitionResult = { ok: true; to: EditStage } | { ok: false; reason: string };

const STAGE_LABELS: Record<EditStage, string> = {
  uploading: "esperando el material",
  preparing: "preparando el material",
  planning: "armando el plan",
  plan_review: "esperando que apruebes el plan",
  voicing: "en locución",
  rendering: "renderizándose",
  in_review: "esperando que apruebes el video",
  approved: "aprobada",
  archived: "descartada",
};

/** Where `event` takes an edit that is at `from`, or why it cannot happen. */
export function nextEditStage(from: EditStage, event: EditEvent): EditTransitionResult {
  const transition: Transition = EDIT_TRANSITIONS[event];
  if (!transition.from.includes(from)) {
    return {
      ok: false,
      reason: `No se puede ${transition.label} con la edición ${STAGE_LABELS[from]}.`,
    };
  }
  if (transition.to !== null) return { ok: true, to: transition.to };
  return { ok: true, to: EDIT_JOB_NEXT[from as EditWorkingStage] };
}

/** Whether `event` needs the operator's note. */
export function editEventNeedsNote(event: EditEvent): boolean {
  const transition: Transition = EDIT_TRANSITIONS[event];
  return transition.needsNote === true;
}

/** Events available from a stage, for the panel's buttons (`jobDone` is the worker's). */
export function availableEditEvents(from: EditStage): EditEvent[] {
  return EDIT_EVENTS.filter(
    (event) =>
      event !== "jobDone" && (EDIT_TRANSITIONS[event].from as readonly EditStage[]).includes(from),
  );
}

/** Spanish description of a stage, for the panel and for errors. */
export function editStageLabel(stage: EditStage): string {
  return STAGE_LABELS[stage];
}

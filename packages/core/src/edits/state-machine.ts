import {
  EDIT_WORKING_STAGES,
  type EditKind,
  type EditStage,
  type EditWorkingStage,
} from "./constants";

// The only way an edit's stage changes (CLAUDE.md, rule 2; ADR 0037). packages/db applies it in a
// transaction; nothing else writes `edits.stage`. Pause and failure are a separate condition
// (./condition.ts), not stages. The AI makes the first cut, the operator works on it in the
// editor, and nothing is paid for without asking: the voice with «Generar voz», the render with
// «Exportar».

type Transition = {
  from: readonly EditStage[];
  /** `null`: depends on the stage (`jobDone`, see EDIT_JOB_NEXT). */
  to: EditStage | null;
  /** The operator's note is required: it tells the AI what to change. */
  needsNote?: boolean;
  /** Spanish, for errors shown to the operator. */
  label: string;
};

/**
 * Where each working stage leads when its job finishes: the voice goes back to the editor. An
 * on-camera video is first transcribed, because the AI cuts it by what is said, and its cut is
 * reviewed before it opens in the editor (ADR 0051).
 */
export const EDIT_JOB_NEXT = {
  takes: {
    preparing: "planning",
    transcribing: "planning",
    planning: "editing",
    checking: "editing",
    voicing: "editing",
    rendering: "in_review",
  },
  camera: {
    preparing: "transcribing",
    transcribing: "planning",
    planning: "checking",
    checking: "editing",
    voicing: "editing",
    rendering: "in_review",
  },
} as const satisfies Record<EditKind, Record<EditWorkingStage, EditStage>>;

/** What an on-camera video cannot do: its voice is the recording's. */
const NOT_ON_CAMERA: readonly EditEvent[] = ["makeVoice"];

export const EDIT_TRANSITIONS = {
  /** The operator finished uploading: the worker prepares the material, then the AI cuts. */
  uploaded: { from: ["uploading"], to: "preparing", label: "terminar de subir el material" },
  /** The job working on the current stage finished: on to the next one. */
  jobDone: { from: EDIT_WORKING_STAGES, to: null, label: "terminar el trabajo" },
  /** The review found something serious: the AI corrects its own cut (ADR 0051). The worker's. */
  sendBack: { from: ["checking"], to: "planning", label: "devolver el corte" },
  /** The AI makes the cut again following the operator's note, from the editor or the review. */
  askAi: {
    from: ["editing", "in_review"],
    to: "planning",
    needsNote: true,
    label: "pedirle cambios a la IA",
  },
  /** The operator saved a change in the editor (a new version). The stage does not change. */
  saveEdit: { from: ["editing"], to: "editing", label: "guardar el cambio" },
  /** «Generar voz»: only now the voice is paid for; then back to the editor. */
  makeVoice: { from: ["editing"], to: "voicing", label: "generar la voz" },
  /** «Exportar»: the render on the server. */
  export: { from: ["editing"], to: "rendering", label: "exportar" },
  /**
   * Back to uploading: to add material from the editor or the review (it is prepared and the AI
   * cuts again), or to fix it when no file could be prepared or nobody talks in the recording.
   */
  addMaterial: {
    from: ["preparing", "transcribing", "editing", "in_review"],
    to: "uploading",
    label: "volver a subir material",
  },
  /** The exported video is good: ready to download. */
  approveVideo: { from: ["in_review"], to: "approved", label: "aprobar el video" },
  /**
   * Back to the editor: from the review, to change something by hand; from the check, to not wait
   * for it; from the voice or the render, only when they failed (no credits, a copy missing):
   * packages/db refuses it while they work.
   */
  backToEditor: {
    from: ["in_review", "checking", "voicing", "rendering"],
    to: "editing",
    label: "volver al editor",
  },
  /** An approved video that needs another look (its approval is lost). */
  reopen: { from: ["approved"], to: "in_review", label: "volver a revisar" },
  archive: {
    from: [
      "uploading",
      "preparing",
      "transcribing",
      "planning",
      "checking",
      "editing",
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
  transcribing: "escuchando la grabación",
  planning: "armando el primer corte",
  checking: "en chequeo",
  editing: "en el editor",
  voicing: "en locución",
  rendering: "renderizándose",
  in_review: "esperando que apruebes el video",
  approved: "aprobada",
  archived: "descartada",
};

/** Where `event` takes an edit of `kind` that is at `from`, or why it cannot happen. */
export function nextEditStage(
  from: EditStage,
  event: EditEvent,
  kind: EditKind,
): EditTransitionResult {
  const transition: Transition = EDIT_TRANSITIONS[event];
  if (!transition.from.includes(from)) {
    return {
      ok: false,
      reason: `No se puede ${transition.label} con la edición ${STAGE_LABELS[from]}.`,
    };
  }
  if (kind === "camera" && NOT_ON_CAMERA.includes(event)) {
    return { ok: false, reason: "Un video a cámara no lleva otra voz: es la de la grabación." };
  }
  if (transition.to !== null) return { ok: true, to: transition.to };
  return { ok: true, to: EDIT_JOB_NEXT[kind][from as EditWorkingStage] };
}

/** Whether `event` needs the operator's note. */
export function editEventNeedsNote(event: EditEvent): boolean {
  const transition: Transition = EDIT_TRANSITIONS[event];
  return transition.needsNote === true;
}

/** What only the worker does. */
const WORKER_EVENTS: readonly EditEvent[] = ["jobDone", "sendBack"];

/** Events available from a stage, for the panel's buttons. */
export function availableEditEvents(from: EditStage, kind: EditKind): EditEvent[] {
  return EDIT_EVENTS.filter(
    (event) => !WORKER_EVENTS.includes(event) && nextEditStage(from, event, kind).ok,
  );
}

/** Spanish description of a stage, for the panel and for errors. */
export function editStageLabel(stage: EditStage): string {
  return STAGE_LABELS[stage];
}

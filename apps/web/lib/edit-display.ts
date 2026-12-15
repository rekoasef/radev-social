import { type EditStage, editStageLabel, isEditWorkingStage } from "@radev/core";
import type { Edit } from "@radev/db";
import type { TallyState } from "@/components/console/tally";

// What the panel shows of an edit: one lamp and one line (ADR 0037).

export type EditView = { tally: TallyState; status: string; working: boolean };

const WAITING: Partial<Record<EditStage, string>> = {
  uploading: "Esperando tu material",
  editing: "En el editor",
  in_review: "Esperando que apruebes el video",
};

export function describeEdit(
  edit: Pick<Edit, "kind" | "stage" | "failure" | "pausedAt">,
): EditView {
  if (edit.stage === "archived") return { tally: "off", status: "Descartada", working: false };
  if (edit.stage === "approved") return { tally: "ready", status: "Aprobada", working: false };
  if (edit.failure) {
    return { tally: "fail", status: `Frenada: ${edit.failure.message}`, working: false };
  }
  if (edit.pausedAt) return { tally: "standby", status: "Pausada", working: false };
  if (isEditWorkingStage(edit.stage)) {
    const label = editStageLabel(edit.stage);
    return { tally: "live", status: label[0]?.toUpperCase() + label.slice(1), working: true };
  }
  // On camera the cut is watched and changed by asking; there is no editor yet (ADR 0037, C3).
  if (edit.kind === "camera" && edit.stage === "editing") {
    return { tally: "cued", status: "Corte listo para mirar", working: false };
  }
  return {
    tally: "cued",
    status: WAITING[edit.stage] ?? editStageLabel(edit.stage),
    working: false,
  };
}

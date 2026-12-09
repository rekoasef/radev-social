import { describe, expect, it } from "vitest";
import { nextAssetRef } from "./assets";
import { canAdvanceEdit, canRunEditJob, type EditCondition } from "./condition";
import { EDIT_INITIAL_STAGE, EDIT_STAGES, EDIT_WORKING_STAGES, type EditStage } from "./constants";
import {
  availableEditEvents,
  EDIT_EVENTS,
  EDIT_JOB_NEXT,
  EDIT_TRANSITIONS,
  type EditEvent,
  editEventNeedsNote,
  editStageLabel,
  nextEditStage,
} from "./state-machine";

/** Every stage reachable from `start`, never taking the events in `avoid`. */
function reachable(start: EditStage, avoid: readonly EditEvent[] = []): Set<EditStage> {
  const seen = new Set<EditStage>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const from = queue.shift() as EditStage;
    for (const event of EDIT_EVENTS) {
      if (avoid.includes(event)) continue;
      const result = nextEditStage(from, event);
      if (!result.ok || seen.has(result.to)) continue;
      seen.add(result.to);
      queue.push(result.to);
    }
  }
  return seen;
}

function walk(start: EditStage, events: readonly EditEvent[]): EditStage[] {
  const path = [start];
  let stage = start;
  for (const event of events) {
    const result = nextEditStage(stage, event);
    if (!result.ok) throw new Error(`${event} desde ${stage}: ${result.reason}`);
    stage = result.to;
    path.push(stage);
  }
  return path;
}

describe("edit state machine", () => {
  it("goes from the upload to the approved video, with the plan's OK in between", () => {
    expect(
      walk(EDIT_INITIAL_STAGE, [
        "uploaded",
        "jobDone",
        "jobDone",
        "approvePlan",
        "jobDone",
        "jobDone",
        "approveVideo",
      ]),
    ).toEqual([
      "uploading",
      "preparing",
      "planning",
      "plan_review",
      "voicing",
      "rendering",
      "in_review",
      "approved",
    ]);
  });

  it("never voices nor renders without the plan's OK", () => {
    const withoutOk = reachable(EDIT_INITIAL_STAGE, ["approvePlan"]);
    expect(withoutOk.has("voicing")).toBe(false);
    expect(withoutOk.has("rendering")).toBe(false);
    expect(withoutOk.has("in_review")).toBe(false);
  });

  it("is never approved without the operator", () => {
    expect(reachable(EDIT_INITIAL_STAGE, ["approveVideo"]).has("approved")).toBe(false);
  });

  it("asks the AI for changes with a note, and the new plan waits for another OK", () => {
    expect(walk("plan_review", ["requestPlanChanges", "jobDone"])).toEqual([
      "plan_review",
      "planning",
      "plan_review",
    ]);
    expect(walk("in_review", ["askAiCorrection", "jobDone"])).toEqual([
      "in_review",
      "planning",
      "plan_review",
    ]);
    expect(editEventNeedsNote("requestPlanChanges")).toBe(true);
    expect(editEventNeedsNote("askAiCorrection")).toBe(true);
    expect(editEventNeedsNote("approvePlan")).toBe(false);
  });

  it("a correction by hand pays for the voice only when the text changed", () => {
    expect(nextEditStage("in_review", "correctWithVoice")).toEqual({ ok: true, to: "voicing" });
    expect(nextEditStage("in_review", "correctPicture")).toEqual({ ok: true, to: "rendering" });
  });

  it("can add material from either desk, and it is prepared and planned again", () => {
    for (const desk of ["plan_review", "in_review"] as const) {
      expect(walk(desk, ["addMaterial", "uploaded", "jobDone", "jobDone"]).at(-1)).toBe(
        "plan_review",
      );
    }
  });

  it("editing the plan by hand keeps it at the desk", () => {
    expect(nextEditStage("plan_review", "editPlan")).toEqual({ ok: true, to: "plan_review" });
  });

  it("each job leads to the next stage, and only from a working stage", () => {
    for (const stage of EDIT_WORKING_STAGES) {
      expect(nextEditStage(stage, "jobDone")).toEqual({ ok: true, to: EDIT_JOB_NEXT[stage] });
    }
    for (const stage of [
      "uploading",
      "plan_review",
      "in_review",
      "approved",
      "archived",
    ] as const) {
      expect(nextEditStage(stage, "jobDone").ok).toBe(false);
    }
  });

  it("reopens an approved video, and anything but a discarded edit can be discarded", () => {
    expect(nextEditStage("approved", "reopen")).toEqual({ ok: true, to: "in_review" });
    for (const stage of EDIT_STAGES) {
      expect(nextEditStage(stage, "archive").ok).toBe(stage !== "archived");
    }
    expect(availableEditEvents("archived")).toEqual([]);
  });

  it("refuses in Spanish, naming the stage", () => {
    const result = nextEditStage("uploading", "approvePlan");
    expect(result).toEqual({
      ok: false,
      reason: "No se puede aprobar el plan con la edición esperando el material.",
    });
  });

  it("offers the panel only the operator's events", () => {
    expect(availableEditEvents("plan_review")).toEqual([
      "requestPlanChanges",
      "editPlan",
      "approvePlan",
      "addMaterial",
      "archive",
    ]);
    expect(availableEditEvents("preparing")).toEqual(["archive"]);
  });

  it("has a label for every stage and a known target for every transition", () => {
    for (const stage of EDIT_STAGES) expect(editStageLabel(stage)).toBeTruthy();
    for (const transition of Object.values(EDIT_TRANSITIONS)) {
      if (transition.to !== null) expect(EDIT_STAGES).toContain(transition.to);
    }
  });
});

describe("edit condition", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const clear: EditCondition = { pausedAt: null, pauseReason: null, resumeAt: null, failure: null };

  it("runs a job only at a working stage, not paused and not failed", () => {
    expect(canRunEditJob("planning", clear, now)).toBe(true);
    expect(canRunEditJob("plan_review", clear, now)).toBe(false);
    const failed = {
      ...clear,
      failure: { stage: "planning" as const, message: "x", retryable: true, at: now },
    };
    expect(canRunEditJob("planning", failed, now)).toBe(false);
    const paused = { ...clear, pausedAt: now, pauseReason: "operator" as const };
    expect(canRunEditJob("planning", paused, now)).toBe(false);
  });

  it("a limit pause that already ended lets the job run", () => {
    const limit = {
      ...clear,
      pausedAt: new Date("2026-12-09T10:00:00Z"),
      pauseReason: "provider_limit" as const,
      resumeAt: new Date("2026-12-09T11:00:00Z"),
    };
    expect(canRunEditJob("planning", limit, now)).toBe(true);
  });

  it("a paused edit can only be discarded", () => {
    const paused = { ...clear, pausedAt: now, pauseReason: "operator" as const };
    expect(canAdvanceEdit(paused, "approvePlan", now).ok).toBe(false);
    expect(canAdvanceEdit(paused, "archive", now).ok).toBe(true);
  });
});

describe("asset names", () => {
  it("takes the first free number of each kind", () => {
    expect(nextAssetRef("video", [])).toBe("v1");
    expect(nextAssetRef("video", ["v1", "v2", "f1"])).toBe("v3");
    expect(nextAssetRef("photo", ["v1", "f2"])).toBe("f1");
    expect(nextAssetRef("logo", [])).toBe("logo1");
    expect(nextAssetRef("voice", ["a1"])).toBe("a2");
  });
});

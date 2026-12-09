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
  it("goes from the upload to the approved video, through the editor", () => {
    expect(
      walk(EDIT_INITIAL_STAGE, [
        "uploaded",
        "jobDone",
        "jobDone",
        "makeVoice",
        "jobDone",
        "export",
        "jobDone",
        "approveVideo",
      ]),
    ).toEqual([
      "uploading",
      "preparing",
      "planning",
      "editing",
      "voicing",
      "editing",
      "rendering",
      "in_review",
      "approved",
    ]);
  });

  it("never pays for the voice without «Generar voz» nor renders without «Exportar»", () => {
    expect(reachable(EDIT_INITIAL_STAGE, ["makeVoice"]).has("voicing")).toBe(false);
    const withoutExport = reachable(EDIT_INITIAL_STAGE, ["export"]);
    expect(withoutExport.has("rendering")).toBe(false);
    expect(withoutExport.has("in_review")).toBe(false);
  });

  it("is never approved without the operator", () => {
    expect(reachable(EDIT_INITIAL_STAGE, ["approveVideo"]).has("approved")).toBe(false);
  });

  it("asks the AI for changes with a note, and the new cut opens in the editor", () => {
    for (const from of ["editing", "in_review"] as const) {
      expect(walk(from, ["askAi", "jobDone"])).toEqual([from, "planning", "editing"]);
    }
    expect(editEventNeedsNote("askAi")).toBe(true);
    expect(editEventNeedsNote("export")).toBe(false);
  });

  it("the voice goes back to the editor, and the review can go back to it too", () => {
    expect(nextEditStage("voicing", "jobDone")).toEqual({ ok: true, to: "editing" });
    expect(nextEditStage("in_review", "backToEditor")).toEqual({ ok: true, to: "editing" });
    // A failed voice (no credits) lets the operator keep editing.
    expect(nextEditStage("voicing", "backToEditor")).toEqual({ ok: true, to: "editing" });
    expect(nextEditStage("rendering", "backToEditor")).toEqual({ ok: true, to: "editing" });
  });

  it("can add material from the editor or the review, and it is prepared and cut again", () => {
    for (const desk of ["editing", "in_review"] as const) {
      expect(walk(desk, ["addMaterial", "uploaded", "jobDone", "jobDone"]).at(-1)).toBe("editing");
    }
  });

  it("saving a change keeps it in the editor", () => {
    expect(nextEditStage("editing", "saveEdit")).toEqual({ ok: true, to: "editing" });
  });

  it("each job leads to the next stage, and only from a working stage", () => {
    for (const stage of EDIT_WORKING_STAGES) {
      expect(nextEditStage(stage, "jobDone")).toEqual({ ok: true, to: EDIT_JOB_NEXT[stage] });
    }
    for (const stage of ["uploading", "editing", "in_review", "approved", "archived"] as const) {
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
    expect(nextEditStage("uploading", "export")).toEqual({
      ok: false,
      reason: "No se puede exportar con la edición esperando el material.",
    });
  });

  it("offers the panel only the operator's events", () => {
    expect(availableEditEvents("editing")).toEqual([
      "askAi",
      "saveEdit",
      "makeVoice",
      "export",
      "addMaterial",
      "archive",
    ]);
    expect(availableEditEvents("preparing")).toEqual(["addMaterial", "archive"]);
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
    expect(canRunEditJob("editing", clear, now)).toBe(false);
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
    expect(canAdvanceEdit(paused, "export", now).ok).toBe(false);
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

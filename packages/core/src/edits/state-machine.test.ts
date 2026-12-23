import { describe, expect, it } from "vitest";
import { nextAssetRef } from "./assets";
import { canAdvanceEdit, canRunEditJob, type EditCondition } from "./condition";
import {
  EDIT_INITIAL_STAGE,
  EDIT_KINDS,
  EDIT_STAGES,
  EDIT_WORKING_STAGES,
  type EditKind,
  type EditStage,
} from "./constants";
import {
  availableEditEvents,
  EDIT_EVENTS,
  EDIT_JOB_NEXT,
  EDIT_TRANSITIONS,
  type EditEvent,
  editEventNeedsNote,
  editStageLabel,
  nextEditStage as nextStage,
} from "./state-machine";

const nextEditStage = (from: EditStage, event: EditEvent, kind: EditKind = "takes") =>
  nextStage(from, event, kind);

/** Every stage reachable from `start`, never taking the events in `avoid`. */
function reachable(
  start: EditStage,
  avoid: readonly EditEvent[] = [],
  kind: EditKind = "takes",
): Set<EditStage> {
  const seen = new Set<EditStage>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const from = queue.shift() as EditStage;
    for (const event of EDIT_EVENTS) {
      if (avoid.includes(event)) continue;
      const result = nextEditStage(from, event, kind);
      if (!result.ok || seen.has(result.to)) continue;
      seen.add(result.to);
      queue.push(result.to);
    }
  }
  return seen;
}

function walk(
  start: EditStage,
  events: readonly EditEvent[],
  kind: EditKind = "takes",
): EditStage[] {
  const path = [start];
  let stage = start;
  for (const event of events) {
    const result = nextEditStage(stage, event, kind);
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
    for (const kind of EDIT_KINDS) {
      for (const stage of EDIT_WORKING_STAGES) {
        const to = EDIT_JOB_NEXT[kind][stage];
        expect(nextEditStage(stage, "jobDone", kind)).toEqual({ ok: true, to });
      }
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
    expect(availableEditEvents("archived", "takes")).toEqual([]);
  });

  it("an on-camera video is transcribed after preparing it, and one by takes never is", () => {
    expect(
      walk(EDIT_INITIAL_STAGE, ["uploaded", "jobDone", "jobDone", "jobDone", "jobDone"], "camera"),
    ).toEqual(["uploading", "preparing", "transcribing", "planning", "checking", "editing"]);
    expect(reachable(EDIT_INITIAL_STAGE).has("transcribing")).toBe(false);
    // With a recording where nobody talks, another one can be uploaded.
    expect(nextEditStage("transcribing", "addMaterial", "camera")).toEqual({
      ok: true,
      to: "uploading",
    });
  });

  it("the check of a cut on camera opens the editor or sends it back, and can be skipped (ADR 0051)", () => {
    expect(walk("planning", ["jobDone", "sendBack", "jobDone", "jobDone"], "camera")).toEqual([
      "planning",
      "checking",
      "planning",
      "checking",
      "editing",
    ]);
    expect(nextEditStage("checking", "backToEditor", "camera")).toEqual({
      ok: true,
      to: "editing",
    });
    expect(availableEditEvents("checking", "camera")).toEqual(["backToEditor", "archive"]);
    expect(nextEditStage("editing", "sendBack", "camera").ok).toBe(false);
    expect(reachable(EDIT_INITIAL_STAGE).has("checking")).toBe(false);
  });

  it("an on-camera video has no other voice; it is exported, and the AI can change it", () => {
    const stages = reachable(EDIT_INITIAL_STAGE, [], "camera");
    expect(stages.has("voicing")).toBe(false);
    for (const stage of ["rendering", "in_review", "approved"] as const) {
      expect(stages.has(stage)).toBe(true);
    }
    expect(nextEditStage("editing", "makeVoice", "camera")).toMatchObject({ ok: false });
    expect(nextEditStage("editing", "export", "camera")).toEqual({ ok: true, to: "rendering" });
    expect(nextEditStage("editing", "askAi", "camera")).toEqual({ ok: true, to: "planning" });
    expect(availableEditEvents("editing", "camera")).toEqual([
      "askAi",
      "saveEdit",
      "export",
      "addMaterial",
      "archive",
    ]);
  });

  it("refuses in Spanish, naming the stage", () => {
    expect(nextEditStage("uploading", "export")).toEqual({
      ok: false,
      reason: "No se puede exportar con la edición esperando el material.",
    });
  });

  it("offers the panel only the operator's events", () => {
    expect(availableEditEvents("editing", "takes")).toEqual([
      "askAi",
      "saveEdit",
      "makeVoice",
      "export",
      "addMaterial",
      "archive",
    ]);
    expect(availableEditEvents("preparing", "takes")).toEqual(["addMaterial", "archive"]);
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

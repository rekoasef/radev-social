import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import {
  type CameraReviewDoc,
  DEFAULT_CAMERA_SOUND,
  type ReviewProblem,
  type SoundMeasure,
} from "@radev/video";
import { describe, expect, it } from "vitest";
import type { AiAnswer, AiRequest } from "../ai";
import { createLogger } from "../logger";
import { type ReviewCameraDeps, reviewCameraEdit } from "./camera-review";

const at = new Date("2026-12-23T12:00:00Z");
const edit = {
  id: "e1",
  kind: "camera",
  brandId: null,
  brief: "Cómo hacemos las bolsas.",
  format: "9x16",
  stage: "checking",
  pausedAt: null,
  pauseReason: null,
  resumeAt: null,
  failure: null,
} as Edit;
const recording = {
  id: "id-v1",
  editId: "e1",
  ref: "v1",
  kind: "video",
  recording: true,
  seconds: 13,
  width: 1080,
  height: 1920,
  preparedFile: "edits/e1/prepared/v1.mp4",
  preparedAt: at,
  problem: null,
  frames: [],
} as unknown as EditAsset;
const words = Array.from({ length: 20 }, (_, i) => ({
  id: i,
  word: `palabra${i}`,
  start: 1 + i / 2,
  end: 1.5 + i / 2,
}));
const transcript = {
  assetId: "id-v1",
  ref: "v1",
  seconds: 13,
  phrases: [{ start: 1, end: 11, words }],
};
const plan = {
  idea: "Las bolsas.",
  pieces: [{ first: 0, last: 19, why: "" }],
  covers: [],
  spelling: [],
  strong: [],
  hook: "Mirá esto",
  hookBehind: false,
  closing: "Hecha a mano",
  sound: DEFAULT_CAMERA_SOUND,
  removed: [],
  doubts: [],
  assetId: "id-v1",
  request: null,
};
const serious = {
  second: 1.2,
  what: "El texto tapa la boca.",
  fix: "Sacá ese texto.",
  serious: true,
};

function setup(
  over: {
    edit?: Edit;
    planVersion?: number;
    before?: CameraReviewDoc;
    image?: Omit<ReviewProblem, "office">[] | "limit";
    sound?: SoundMeasure | "fails";
    stage?: "gone";
  } = {},
) {
  const calls = {
    finished: [] as { document: EditDocumentOut; event: string }[],
    requests: [] as AiRequest<unknown>[],
    frames: [] as number[],
    removed: [] as string[],
    written: [] as string[],
  };
  const deps: ReviewCameraDeps = {
    getEdit: async () => over.edit ?? edit,
    currentDocument: async (_id, kind) => {
      if (kind === "plan") return { version: over.planVersion ?? 1, data: plan };
      return kind === "transcript" ? { version: 1, data: transcript } : null;
    },
    currentReview: async () => (over.before ? { data: over.before } : null),
    listAssets: async () => [recording],
    brand: async () => null,
    exists: async () => true,
    copy: async () => {},
    write: async (path) => {
      calls.written.push(path);
    },
    read: async () => new Uint8Array(),
    makeDir: async () => {},
    absolute: (path) => `/media/${path}`,
    ffmpeg: async () => {},
    withCutOut: (work) => work(null),
    removeFolder: async (path) => {
      calls.removed.push(path);
    },
    ai: {
      reject: async () => {},
      run: async <T>(_edit: unknown, request: AiRequest<T>): Promise<AiAnswer<T>> => {
        calls.requests.push(request as AiRequest<unknown>);
        if (over.image === "limit") {
          const error = { kind: "rate_limited", message: "Límite.", retryable: true } as const;
          return { ok: false, error } as unknown as AiAnswer<T>;
        }
        return { ok: true, data: { problems: over.image ?? [] } as T, runId: "run1" };
      },
    },
    stills: async (_props, _dir, frames) => {
      calls.frames.push(...frames);
      return frames.map(() => new Uint8Array([1]));
    },
    sound: async () => {
      if (over.sound === "fails") throw new Error("Chrome se cerró.");
      return (
        over.sound ?? {
          loudness: -14,
          peak: -1,
          heard: words.map((w) => ({ word: w.word, start: w.start - 1 })),
        }
      );
    },
    finish: async (_id, document, event) => {
      calls.finished.push({ document, event });
      return over.stage === "gone"
        ? { ok: false, reason: "ya no está en chequeo" }
        : { ok: true, from: "checking", to: event === "sendBack" ? "planning" : "editing" };
    },
    log: createLogger({ write: () => {} } as never),
  };
  const run = () => reviewCameraEdit(deps, { editId: "e1" });
  const saved = () => calls.finished[0]?.document.data as CameraReviewDoc;
  return { calls, run, saved };
}

describe("reviewCameraEdit (ADR 0051)", () => {
  it("opens a good cut in the editor, with both offices done", async () => {
    const t = setup();
    expect(await t.run()).toBe("passed");
    expect(t.calls.finished[0]?.event).toBe("jobDone");
    expect(t.saved()).toEqual({
      planVersion: 1,
      round: 1,
      done: ["image", "sound"],
      problems: [],
      verdict: "pass",
    });
    // One image per frame, each with its second.
    expect(t.calls.requests[0]?.images).toHaveLength(t.calls.frames.length);
    expect(t.calls.requests[0]?.images?.[0]?.note).toContain("«Mirá esto»");
  });

  it("works apart from the export's files, and throws them away", async () => {
    const t = setup();
    await t.run();
    expect(t.calls.written.length).toBeGreaterThan(0);
    expect(t.calls.written.every((path) => path.startsWith("edits/e1/review/"))).toBe(true);
    expect(t.calls.removed).toEqual(["edits/e1/review"]);
  });

  it("sends a serious problem back to the cut, and stops at the limit", async () => {
    const t = setup({ image: [serious] });
    expect(await t.run()).toBe("back");
    expect(t.calls.finished[0]?.event).toBe("sendBack");
    expect(t.saved().problems).toEqual([{ ...serious, office: "image" }]);

    const before = { ...t.saved(), planVersion: 2, round: 2 };
    const last = setup({ image: [serious], before, planVersion: 3 });
    expect(await last.run()).toBe("passed");
    expect(last.saved()).toMatchObject({ round: 3, verdict: "pass" });
    expect(last.saved().problems).toHaveLength(1);
  });

  it("goes on without the office that could not work", async () => {
    const noImage = setup({ image: "limit" });
    expect(await noImage.run()).toBe("passed");
    expect(noImage.saved().done).toEqual(["sound"]);
    const noSound = setup({ sound: "fails" });
    expect(await noSound.run()).toBe("passed");
    expect(noSound.saved().done).toEqual(["image"]);
  });

  it("does nothing at another stage, or if the operator did not wait", async () => {
    const early = setup({ edit: { ...edit, stage: "editing" } });
    expect(await early.run()).toBe("skipped");
    expect(early.calls.requests).toEqual([]);
    expect(await setup({ image: [serious], stage: "gone" }).run()).toBe("skipped");
  });
});

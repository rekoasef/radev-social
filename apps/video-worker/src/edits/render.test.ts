import type { EditFailure } from "@radev/core";
import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import type { EditPlanDoc, EditRenderDoc } from "@radev/video";
import type { EditVideoProps } from "@radev/video/render";
import { describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { type RenderEditDeps, renderEdit } from "./render";

const at = new Date("2026-12-09T12:00:00Z");

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "takes",
  brandId: "b1",
  name: "Casa",
  brief: "Un aviso de la casa.",
  facts: "2 habitaciones",
  format: "9x16",
  voiceSource: "none",
  voiceId: null,
  stage: "rendering",
  pausedAt: null,
  pauseReason: null,
  resumeAt: null,
  failure: null,
  note: null,
  scriptRequest: null,
  publishRequest: null,
  approvedAt: null,
  originalsDeletedAt: null,
  createdAt: at,
  updatedAt: at,
  ...over,
});

const asset = (ref: string, over: Partial<EditAsset> = {}): EditAsset => ({
  id: `id-${ref}`,
  editId: "e1",
  ref,
  kind: "video",
  recording: false,
  originalName: `${ref}.mov`,
  file: `edits/e1/original/${ref}.mov`,
  mime: "video/quicktime",
  bytes: 1000,
  seconds: 20,
  width: 1080,
  height: 1920,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: [],
  faces: null,
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});

const scene = (over: Partial<EditPlanDoc["scenes"][number]> = {}) => ({
  asset: "v1",
  from: 0,
  seconds: 6,
  say: "",
  title: "Con 2 habitaciones",
  chips: [],
  keepSound: false,
  why: "",
  ...over,
});

const plan = (over: Partial<EditPlanDoc> = {}): EditPlanDoc => ({
  idea: "Un aviso.",
  scenes: [scene(), scene({ title: "" })],
  end: { title: "Reservá", cta: "Escribinos" },
  music: { asset: null, volume: 0.2 },
  missing: [],
  discarded: [],
  questions: [],
  request: null,
  ...over,
});

function setup(over: { edit?: Edit; plan?: EditPlanDoc; files?: string[]; seconds?: number } = {}) {
  const files = new Set(over.files ?? ["edits/e1/prepared/v1.mp4"]);
  const calls = {
    rendered: [] as { props: EditVideoProps; publicDir: string; outFile: string }[],
    completed: [] as EditDocumentOut[][],
    failed: [] as EditFailure[],
    copied: [] as [string, string][],
    beds: [] as string[],
    ffmpeg: [] as (readonly string[])[],
    removed: [] as string[],
  };
  const deps: RenderEditDeps = {
    getEdit: async () => over.edit ?? edit(),
    currentPlan: async () => ({ version: 4, data: over.plan ?? plan() }),
    currentVoice: async () => null,
    listAssets: async () => [asset("v1")],
    brand: async () => ({
      accent: "#ff0055",
      font: { family: "Fraunces Variable", weight: 700 },
      logo: "lumus/brand/logo.PNG",
    }),
    exists: async (path) => files.has(path),
    copy: async (from, to) => {
      calls.copied.push([from, to]);
    },
    remove: async (path) => {
      calls.removed.push(path);
    },
    writeBed: async (path) => {
      calls.beds.push(path);
      files.add(path);
    },
    absolute: (path) => `/media/${path}`,
    render: async (props, publicDir, outFile) => {
      calls.rendered.push({ props, publicDir, outFile });
      return 90_000;
    },
    ffmpeg: async (args) => {
      calls.ffmpeg.push(args);
    },
    probe: async () => ({
      seconds: over.seconds ?? 12,
      width: 1080,
      height: 1920,
      bytes: 9_000_000,
    }),
    complete: async (_id, documents) => {
      calls.completed.push(documents);
      return { ok: true, from: "rendering", to: "in_review" };
    },
    recordRender: async () => {},
    fail: async (_id, failure) => {
      calls.failed.push(failure);
    },
    now: () => at,
    log: createLogger({ service: "test" }, "error"),
  };
  return { deps, calls };
}

describe("renderEdit", () => {
  it("renders with the 1920 px copies, the brand and the music made by code", async () => {
    const { deps, calls } = setup();
    expect(await renderEdit(deps, { editId: "e1" })).toBe("rendered");
    const job = calls.rendered[0];
    expect(job?.publicDir).toBe("/media/edits/e1");
    expect(job?.outFile).toBe("/media/edits/e1/render/raw.mp4");
    expect(job?.props).toMatchObject({
      base: "",
      music: "music/bed.wav",
      logo: "brand/logo.png",
      accent: "#ff0055",
      font: { family: "Fraunces Variable", weight: 700 },
    });
    expect(job?.props.assets.v1?.src).toBe("prepared/v1.mp4");
    expect(calls.copied).toEqual([["lumus/brand/logo.PNG", "edits/e1/brand/logo.png"]]);
    expect(calls.beds).toEqual(["edits/e1/music/bed.wav"]);
    // The sound at −14 LUFS into the final file; the raw one is removed.
    expect(calls.ffmpeg[0]?.at(-1)).toBe("/media/edits/e1/render/video.mp4");
    expect(calls.removed).toEqual(["edits/e1/render/raw.mp4"]);
    const doc = calls.completed[0]?.[0]?.data as EditRenderDoc;
    expect(doc).toMatchObject({ file: "render/video.mp4", seconds: 12, planVersion: 4 });
  });

  it("does not write the music twice", async () => {
    const { deps, calls } = setup({
      files: ["edits/e1/prepared/v1.mp4", "edits/e1/music/bed.wav"],
    });
    await renderEdit(deps, { editId: "e1" });
    expect(calls.beds).toEqual([]);
  });

  it("refuses a plan with a number that is not in the data", async () => {
    const { deps, calls } = setup({
      plan: plan({ scenes: [scene({ title: "3 habitaciones" }), scene()] }),
    });
    expect(await renderEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]?.message).toContain("3");
    expect(calls.rendered).toEqual([]);
  });

  it("stops when a copy is missing (the originals were deleted)", async () => {
    const { deps, calls } = setup({ files: [] });
    expect(await renderEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]).toMatchObject({ retryable: false });
  });

  it("a video of the wrong length does not go to the review", async () => {
    const { deps, calls } = setup({ seconds: 30 });
    expect(await renderEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.completed).toEqual([]);
  });

  it("does nothing outside «rendering»", async () => {
    const { deps, calls } = setup({ edit: edit({ stage: "editing" }) });
    expect(await renderEdit(deps, { editId: "e1" })).toBe("skipped");
    expect(calls.rendered).toEqual([]);
  });
});

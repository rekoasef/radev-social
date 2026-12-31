import type { EditFailure } from "@radev/core";
import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import {
  type BeforeAfterProps,
  type CameraPlanDoc,
  type CameraVideoProps,
  cameraVideoFrames,
  DEFAULT_CAMERA_SOUND,
  type EditRenderDoc,
  type EditTranscriptDoc,
  joinTranscripts,
} from "@radev/video";
import { describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import type { CutOut } from "../matte";
import { framesArgs, maskPng } from "./behind";
import { type RenderCameraDeps, renderCameraEdit } from "./camera-render";

const at = new Date("2026-12-15T12:00:00Z");

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "camera",
  brandId: "b1",
  name: "Parce",
  brief: "Cómo hacemos las bolsas.",
  facts: "",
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
  seconds: 30,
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

/** Twenty words, one every half second, in two phrases with a second of pause. */
const transcript = {
  assetId: "id-v1",
  ref: "v1",
  seconds: 13,
  phrases: [0, 1].map((p) => {
    const start = 1 + p * 6;
    const words = Array.from({ length: 10 }, (_, i) => ({
      id: p * 10 + i,
      word: `palabra${p * 10 + i}`,
      start: start + i * 0.5,
      end: start + (i + 1) * 0.5,
    }));
    return { start, end: start + 5, words };
  }),
};

const plan = (over: Partial<CameraPlanDoc> = {}): CameraPlanDoc => ({
  idea: "Las bolsas.",
  pieces: [
    { first: 0, last: 9, why: "" },
    { first: 10, last: 19, why: "" },
  ],
  covers: [
    {
      first: 3,
      last: 6,
      moment: "v2.1",
      from: 0,
      link: "same",
      why: "",
      asset: "v2",
      focus: "center",
      shows: "Tela",
    },
  ],
  spelling: [],
  strong: [12],
  closing: "Hecha a mano",
  sound: DEFAULT_CAMERA_SOUND,
  captions: undefined,
  removed: [],
  doubts: [],
  assetId: "id-v1",
  request: null,
  ...over,
});

function setup(
  over: {
    edit?: Edit;
    plan?: CameraPlanDoc;
    transcript?: EditTranscriptDoc;
    assets?: EditAsset[];
    files?: string[];
    cutOut?: CutOut;
    raw?: number;
    secondFails?: boolean;
  } = {},
) {
  const files = new Set(over.files ?? ["edits/e1/prepared/v1.mp4", "edits/e1/prepared/v2.mp4"]);
  const calls = {
    rendered: [] as { props: CameraVideoProps; publicDir: string; outFile: string }[],
    second: [] as { props: BeforeAfterProps; publicDir: string; outFile: string }[],
    completed: [] as EditDocumentOut[][],
    failed: [] as EditFailure[],
    copied: [] as [string, string][],
    written: [] as string[],
    dirs: [] as string[],
    removed: [] as string[],
    ffmpeg: [] as (readonly string[])[],
  };
  const deps: RenderCameraDeps = {
    getEdit: async () => over.edit ?? edit(),
    currentDocument: async (_id, kind) =>
      kind === "plan"
        ? { version: 3, data: over.plan ?? plan() }
        : kind === "transcript"
          ? { version: 1, data: over.transcript ?? transcript }
          : null,
    listAssets: async () =>
      over.assets ?? [asset("v1", { recording: true, seconds: 13 }), asset("v2")],
    brand: async () => ({ accent: "#e8432a", font: null, logo: "parce/brand/logo.png" }),
    exists: async (path) => files.has(path),
    copy: async (from, to) => {
      calls.copied.push([from, to]);
    },
    write: async (path) => {
      calls.written.push(path);
    },
    read: async () => new Uint8Array(over.raw ?? 0),
    removeFolder: async (path) => {
      calls.removed.push(path);
    },
    withCutOut: async (work) => work(over.cutOut ?? null),
    makeDir: async (path) => {
      calls.dirs.push(path);
    },
    remove: async () => {},
    absolute: (path) => `/media/${path}`,
    render: async (props, publicDir, outFile) => {
      calls.rendered.push({ props, publicDir, outFile });
      return 120_000;
    },
    ffmpeg: async (args) => {
      calls.ffmpeg.push(args);
    },
    renderBeforeAfter: async (props, publicDir, outFile) => {
      calls.second.push({ props, publicDir, outFile });
      if (over.secondFails) throw new Error("Chrome died");
      return 30_000;
    },
    probe: async () => {
      const props = calls.rendered[0]?.props;
      return {
        seconds: props ? cameraVideoFrames(props) / 30 : 0,
        width: 1080,
        height: 1920,
        bytes: 9_000_000,
      };
    },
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

describe("renderCameraEdit", () => {
  it("cleans the voice, makes the music and effects, copies the logo and renders", async () => {
    const { deps, calls } = setup();
    expect(await renderCameraEdit(deps, { editId: "e1" })).toBe("rendered");
    expect(calls.dirs).toEqual(["edits/e1/sound"]);
    const [voice, loudness] = calls.ffmpeg;
    expect(voice).toContain("/media/edits/e1/prepared/v1.mp4");
    expect(voice?.at(-1)).toBe("/media/edits/e1/sound/voice.wav");
    expect(voice?.join(" ")).toContain("deesser");
    expect(loudness?.join(" ")).toContain("loudnorm=I=-14");
    expect(calls.written).toEqual(["edits/e1/sound/music.wav", "edits/e1/sound/effects.wav"]);
    expect(calls.copied).toEqual([["parce/brand/logo.png", "edits/e1/brand/logo.png"]]);
    const job = calls.rendered[0];
    expect(job?.publicDir).toBe("/media/edits/e1");
    expect(job?.props.people[0]).toMatchObject({
      src: "prepared/v1.mp4",
      voice: "sound/voice.wav",
    });
    expect(job?.props.sound).toMatchObject({
      music: { src: "sound/music.wav", uploaded: false },
      effects: "sound/effects.wav",
    });
    expect(job?.props.closing).toMatchObject({ text: "Hecha a mano", logo: "brand/logo.png" });
    const doc = calls.completed[0]?.[0]?.data as EditRenderDoc;
    expect(doc).toMatchObject({ file: "render/video.mp4", planVersion: 3, voiceVersion: null });
    // Making the music takes the CPU: next to another heavy process, more than the usual 5 s.
  }, 20_000);

  it("makes the before and after over the finished video, only when it was asked for", async () => {
    const asked = { top: "Lo grabé así", bottom: "y quedó así", call: "Comentá BOLSA" };
    const { deps, calls } = setup({ plan: plan({ beforeAfter: asked }) });
    expect(await renderCameraEdit(deps, { editId: "e1" })).toBe("rendered");
    const main = calls.rendered[0]?.props as CameraVideoProps;
    expect(calls.second[0]).toMatchObject({
      publicDir: "/media/edits/e1",
      outFile: "/media/edits/e1/render/antes-despues.mp4",
      props: {
        ...asked,
        after: "render/video.mp4",
        recorded: 390,
        frames: cameraVideoFrames(main),
      },
    });
    expect(calls.second[0]?.props.pieces.map((p) => p.source)).toEqual(
      main.pieces.map((p) => p.source),
    );
    expect(calls.completed[0]?.[0]?.data).toMatchObject({
      beforeAfter: { file: "render/antes-despues.mp4", bytes: 9_000_000 },
    });

    const wide = setup({ edit: edit({ format: "16x9" }), plan: plan({ beforeAfter: asked }) });
    wide.deps.probe = async () => ({
      seconds: cameraVideoFrames(wide.calls.rendered[0]?.props as CameraVideoProps) / 30,
      width: 1920,
      height: 1080,
      bytes: 9_000_000,
    });
    expect(await renderCameraEdit(wide.deps, { editId: "e1" })).toBe("rendered");
    const none = setup();
    await renderCameraEdit(none.deps, { editId: "e1" });
    expect([...wide.calls.second, ...none.calls.second]).toEqual([]);
    expect(none.calls.completed[0]?.[0]?.data).not.toHaveProperty("beforeAfter");
  }, 30_000);

  it("delivers the video even if the before and after cannot be made", async () => {
    const { deps, calls } = setup({
      plan: plan({ beforeAfter: { top: "Antes", bottom: "Después", call: null } }),
      secondFails: true,
    });
    expect(await renderCameraEdit(deps, { editId: "e1" })).toBe("rendered");
    const doc = calls.completed[0]?.[0]?.data as EditRenderDoc;
    expect(doc.file).toBe("render/video.mp4");
    expect(doc.beforeAfter).toHaveProperty("problem");
  }, 20_000);

  it("plays the uploaded music and makes none, and nothing of the code's with the sound off", async () => {
    const uploaded = setup({
      assets: [
        asset("v1", { recording: true, seconds: 13 }),
        asset("v2"),
        asset("m1", { kind: "music", preparedFile: "edits/e1/prepared/m1.m4a" }),
      ],
    });
    await renderCameraEdit(uploaded.deps, { editId: "e1" });
    expect(uploaded.calls.written).toEqual(["edits/e1/sound/effects.wav"]);
    expect(uploaded.calls.rendered[0]?.props.sound.music).toMatchObject({
      src: "prepared/m1.m4a",
      uploaded: true,
    });

    const quiet = setup({
      plan: plan({ sound: { ...DEFAULT_CAMERA_SOUND, music: false, effects: false } }),
    });
    await renderCameraEdit(quiet.deps, { editId: "e1" });
    expect(quiet.calls.written).toEqual([]);
    expect(quiet.calls.rendered[0]?.props.sound).toMatchObject({ music: null, effects: null });
  });

  it("does not render without the copies, a cut of another recording, or a talk too short", async () => {
    const gone = setup({ files: ["edits/e1/prepared/v1.mp4"] });
    expect(await renderCameraEdit(gone.deps, { editId: "e1" })).toBe("failed");
    expect(gone.calls.failed[0]?.message).toContain("«v2»");

    const other = setup({ plan: plan({ assetId: "id-v9" }) });
    expect(await renderCameraEdit(other.deps, { editId: "e1" })).toBe("failed");

    const short = setup({ plan: plan({ pieces: [{ first: 0, last: 3, why: "" }], covers: [] }) });
    expect(await renderCameraEdit(short.deps, { editId: "e1" })).toBe("failed");
    expect(short.calls.failed[0]).toMatchObject({ stage: "rendering", retryable: false });
    expect(short.calls.rendered).toEqual([]);
  });

  it("leaves alone an edit made from takes or at another stage", async () => {
    expect(
      await renderCameraEdit(setup({ edit: edit({ kind: "takes" }) }).deps, { editId: "e1" }),
    ).toBe("skipped");
    expect(
      await renderCameraEdit(setup({ edit: edit({ stage: "editing" }) }).deps, { editId: "e1" }),
    ).toBe("skipped");
  });
});

describe("several recordings (C10)", () => {
  const joined = joinTranscripts([
    { assetId: "id-v1", ref: "v1", transcript },
    { assetId: "id-v3", ref: "v3", transcript },
  ]);
  const assets = [
    asset("v1", { recording: true, seconds: 13 }),
    asset("v2"),
    asset("v3", { recording: true, seconds: 13 }),
  ];
  const cut = (pieces: [number, number][]) =>
    plan({
      pieces: pieces.map(([first, last]) => ({ first, last, why: "" })),
      covers: [],
      recordings: ["id-v1", "id-v3"],
    });
  const files = ["edits/e1/prepared/v1.mp4", "edits/e1/prepared/v3.mp4"];

  it("cleans the voice of each one, and each piece plays its own", async () => {
    const both = cut([
      [0, 9],
      [10, 19],
      [30, 39],
    ]);
    const t = setup({ plan: both, transcript: joined, assets, files });
    expect(await renderCameraEdit(t.deps, { editId: "e1" })).toBe("rendered");
    const props = t.calls.rendered[0]?.props;
    expect(props?.people.map((p) => [p.src, p.voice])).toEqual([
      ["prepared/v1.mp4", "sound/voice.wav"],
      ["prepared/v3.mp4", "sound/voice-2.wav"],
    ]);
    expect(props?.pieces.map((p) => p.person)).toEqual([0, 0, 1]);
  });

  it("needs only the ones the cut uses", async () => {
    const [first] = files as [string];
    const one = cut([
      [0, 9],
      [10, 19],
    ]);
    const t = setup({ plan: one, transcript: joined, assets, files: [first] });
    expect(await renderCameraEdit(t.deps, { editId: "e1" })).toBe("rendered");
    expect(t.calls.rendered[0]?.props.people.map((p) => p.voice)).toEqual([
      "sound/voice.wav",
      null,
    ]);
    const second = cut([
      [10, 19],
      [20, 29],
    ]);
    const missing = setup({ plan: second, transcript: joined, assets, files: [first] });
    expect(await renderCameraEdit(missing.deps, { editId: "e1" })).toBe("failed");
  });
});

describe("the big words behind the person (C7)", () => {
  /** A person from 30 % down, in the middle, on every frame asked for. */
  const person: CutOut = async ({ data, width, height }) =>
    Array.from({ length: data.length / (width * height * 3) }, () => {
      const alpha = new Uint8Array(width * height);
      for (let y = Math.round(height * 0.3); y < height; y++) {
        alpha.fill(255, y * width + width * 0.35, y * width + width * 0.65);
      }
      return { width, height, alpha };
    });
  const withBig = plan({ big: [{ at: 12, text: "palabra12" }] });

  it("cuts the person out only on the frames of the text, and throws the masks away", async () => {
    const t = setup({ plan: withBig, cutOut: person, raw: 512 * 896 * 3 * 2 });
    expect(await renderCameraEdit(t.deps, { editId: "e1" })).toBe("rendered");
    const text = t.calls.rendered[0]?.props.behind[0];
    expect(text).toMatchObject({ at: 12, masks: "masks/0" });
    const masks = t.calls.written.filter((path) => path.startsWith("edits/e1/masks/0/"));
    expect(masks).toHaveLength(text?.frames ?? 0);
    expect(masks[0]).toBe("edits/e1/masks/0/0.png");
    expect(t.calls.removed).toEqual(["edits/e1/masks"]);
  });

  it("leaves the text in front, and the video comes out, without a model or if it fails", async () => {
    const broken: CutOut = async () => {
      throw new Error("no memory");
    };
    for (const cutOut of [undefined, broken]) {
      const t = setup({ plan: withBig, ...(cutOut ? { cutOut } : {}) });
      expect(await renderCameraEdit(t.deps, { editId: "e1" })).toBe("rendered");
      expect(t.calls.rendered[0]?.props.behind).toMatchObject([{ at: 12, masks: null }]);
    }
  });

  it("does not touch a cut without them", async () => {
    const t = setup({ cutOut: person });
    await renderCameraEdit(t.deps, { editId: "e1" });
    expect(t.calls.written.some((path) => path.includes("masks"))).toBe(false);
    expect(t.calls.removed).toEqual([]);
  });

  it("asks ffmpeg from half a frame before, and writes a PNG with transparency", () => {
    const args = framesArgs("in.mp4", { source: 90, frames: 36 }, { width: 512, height: 896 }, "o");
    expect(args.join(" ")).toContain("-ss 2.9833 -i in.mp4 -an -frames:v 36");
    // Without it the first frame comes twice and every mask is one frame late.
    expect(args.join(" ")).toContain("-fps_mode passthrough");
    const png = Buffer.from(maskPng({ width: 2, height: 1, alpha: new Uint8Array([0, 255]) }));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([2, 1, 4]);
  });
});

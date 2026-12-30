import type { Edit, EditAsset, PreparedAsset } from "@radev/db";
import { describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { type PrepareEditDeps, prepareEdit } from "./prepare";

const at = new Date("2026-12-09T12:00:00Z");

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "takes",
  brandId: null,
  name: "Casa",
  brief: "Aviso",
  facts: "",
  format: "9x16",
  voiceSource: "elevenlabs",
  voiceId: null,
  stage: "preparing",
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

const asset = (over: Partial<EditAsset>): EditAsset => ({
  id: "a1",
  editId: "e1",
  ref: "v1",
  kind: "video",
  recording: false,
  originalName: "IMG_1.MOV",
  file: "edits/e1/original/u1.mov",
  mime: "video/quicktime",
  bytes: 1000,
  seconds: null,
  width: null,
  height: null,
  preparedFile: null,
  frames: null,
  faces: null,
  preparedAt: null,
  problem: null,
  createdAt: at,
  ...over,
});

const videoProbe = (seconds: number) => ({
  streams: [{ codec_type: "video", width: 1080, height: 1920 }, { codec_type: "audio" }],
  format: { duration: String(seconds) },
});

function setup(assets: EditAsset[], over: Partial<PrepareEditDeps> = {}, current = edit()) {
  const rows = new Map(assets.map((a) => [a.id, { ...a }]));
  const calls = {
    ffmpeg: [] as string[][],
    completed: 0,
    failed: [] as string[],
    cleared: 0,
    catalog: [] as string[],
  };
  const deps: PrepareEditDeps = {
    getEdit: async () => current,
    listAssets: async () => [...rows.values()],
    setPrepared: async (id, prepared: PreparedAsset) => {
      const row = rows.get(id);
      if (row) rows.set(id, { ...row, ...prepared, preparedAt: at });
    },
    setProblem: async (id, problem) => {
      const row = rows.get(id);
      if (row) rows.set(id, { ...row, problem });
    },
    addToCatalog: async (_id, asset, shows) => {
      calls.catalog.push(`${asset.ref}: ${shows}`);
    },
    complete: async () => {
      calls.completed++;
      return { ok: true, from: "preparing", to: "planning" };
    },
    fail: async (_id, failure) => {
      calls.failed.push(failure.message);
    },
    clearUploads: async () => {
      calls.cleared++;
    },
    absolute: (path) => `/media/${path}`,
    ensureDir: async () => {},
    ffmpeg: async (args) => {
      calls.ffmpeg.push([...args]);
    },
    findFaces: async () => [{ at: 0, x: 0.8, y: 0.4, h: 0.2 }],
    ffprobe: async () => videoProbe(4),
    now: () => at,
    log: createLogger({ service: "test" }, "error"),
    ...over,
  };
  return { deps, rows, calls };
}

describe("edit.prepare", () => {
  it("prepares each file, takes its frames and moves the edit on", async () => {
    const { deps, rows, calls } = setup([
      asset({}),
      asset({ id: "a2", ref: "f1", kind: "photo", file: "edits/e1/original/u2.jpg" }),
    ]);
    expect(await prepareEdit(deps, { editId: "e1" })).toBe("prepared");
    const video = rows.get("a1");
    expect(video?.preparedFile).toBe("edits/e1/prepared/v1.mp4");
    expect(video?.seconds).toBe(4);
    expect(video?.frames?.map((f) => f.at)).toEqual([0.2, 0.7, 1.2, 1.7, 2.2, 2.7, 3.2, 3.7]);
    expect(video?.frames?.[0]?.file).toBe("edits/e1/frames/v1/0.2.jpg");
    const photo = rows.get("a2");
    expect(photo?.seconds).toBeNull();
    expect(photo?.frames).toEqual([{ at: 0, file: "edits/e1/frames/f1/0.0.jpg" }]);
    expect(calls.completed).toBe(1);
    expect(calls.cleared).toBe(1);
  });

  it("follows the face of a recording, looks at it once a second, and does without it (ADR 0053)", async () => {
    const recording = asset({ recording: true });
    const { deps, rows } = setup([recording], {}, edit({ kind: "camera" }));
    expect(await prepareEdit(deps, { editId: "e1" })).toBe("prepared");
    expect(rows.get("a1")?.faces).toEqual([{ at: 0, x: 0.8, y: 0.4, h: 0.2 }]);
    expect(rows.get("a1")?.frames?.map((f) => f.at)).toEqual([0.2, 1.2, 2.2, 3.2]);

    const failing = setup(
      [recording],
      {
        findFaces: async () => {
          throw new Error("no model");
        },
      },
      edit({ kind: "camera" }),
    );
    expect(await prepareEdit(failing.deps, { editId: "e1" })).toBe("prepared");
    expect(failing.rows.get("a1")?.faces).toBeNull();
    // A take is not somebody talking to the camera.
    const take = setup([asset({})]);
    await prepareEdit(take.deps, { editId: "e1" });
    expect(take.rows.get("a1")?.faces).toBeNull();
  });

  it("does not prepare twice what is already done (rule 8)", async () => {
    const { deps, calls } = setup([asset({ preparedAt: at, preparedFile: "x" })]);
    expect(await prepareEdit(deps, { editId: "e1" })).toBe("prepared");
    expect(calls.ffmpeg).toEqual([]);
  });

  it("marks an unreadable file and goes on with the others", async () => {
    const { deps, rows } = setup(
      [asset({}), asset({ id: "a2", ref: "v2", file: "edits/e1/original/broken.mov" })],
      {
        ffprobe: async (path) =>
          path.includes("broken") ? Promise.reject(new Error("x")) : videoProbe(4),
      },
    );
    expect(await prepareEdit(deps, { editId: "e1" })).toBe("prepared");
    expect(rows.get("a2")?.problem).toMatch(/No se pudo leer/);
    expect(rows.get("a1")?.preparedAt).toEqual(at);
  });

  it("makes the editor's copy of a video, and takes the frames from it", async () => {
    const { deps, calls } = setup([asset({})]);
    await prepareEdit(deps, { editId: "e1" });
    const [convert, ...frames] = calls.ffmpeg;
    expect(convert?.at(-1)).toBe("/media/edits/e1/proxy/v1.mp4");
    expect(frames[0]).toContain("/media/edits/e1/proxy/v1.mp4");
  });

  it("marks a file whose conversion fails", async () => {
    const { deps, rows } = setup([asset({}), asset({ id: "a2", ref: "f1", kind: "photo" })], {
      ffmpeg: async (args) => {
        if (args.includes("/media/edits/e1/prepared/f1.jpg"))
          throw new Error("ffmpeg terminó con 1");
      },
    });
    expect(await prepareEdit(deps, { editId: "e1" })).toBe("prepared");
    expect(rows.get("a2")?.problem).toBe("No se pudo preparar: puede estar dañado.");
  });

  it("stops the edit when no video or photo can be used", async () => {
    const { deps, calls } = setup(
      [asset({}), asset({ id: "a2", ref: "m1", kind: "music", file: "edits/e1/original/m.mp3" })],
      { ffprobe: async () => ({ streams: [{ codec_type: "audio" }], format: { duration: "30" } }) },
    );
    expect(await prepareEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed).toEqual([
      "Ningún video ni foto se pudo usar: mirá el problema de cada archivo, volvé a subir y probá de nuevo.",
    ]);
    expect(calls.completed).toBe(0);
  });

  it("on camera, stops without a usable recording, even with other takes", async () => {
    const camera = edit({ kind: "camera", voiceSource: "none" });
    const recording = { id: "a2", ref: "v2", recording: true, file: "edits/e1/original/rec.mp4" };
    const silent = setup(
      [asset({}), asset(recording)],
      {
        ffprobe: async (path) => {
          const probe = videoProbe(4);
          return path.includes("rec") ? { ...probe, streams: probe.streams.slice(0, 1) } : probe;
        },
      },
      camera,
    );
    expect(await prepareEdit(silent.deps, { editId: "e1" })).toBe("failed");
    expect(silent.rows.get("a2")?.problem).toContain("no tiene sonido");
    expect(silent.calls.failed[0]).toContain("La grabación a cámara");

    const fine = setup([asset(recording)], {}, camera);
    expect(await prepareEdit(fine.deps, { editId: "e1" })).toBe("prepared");
  });

  it("does nothing for an edit that is not being prepared, is paused or failed", async () => {
    for (const current of [
      edit({ stage: "uploading" }),
      edit({ pausedAt: at, pauseReason: "operator" }),
      edit({
        failure: { stage: "preparing", message: "x", retryable: true, at: at.toISOString() },
      }),
    ]) {
      const { deps, calls } = setup([asset({})], {}, current);
      expect(await prepareEdit(deps, { editId: "e1" })).toBe("skipped");
      expect(calls.ffmpeg).toEqual([]);
    }
  });

  it("prepares by itself a file uploaded from the editor, and the edit stays there (ADR 0054)", async () => {
    const editing = edit({ kind: "camera", stage: "editing" });
    const { deps, rows, calls } = setup(
      [asset({ preparedAt: at }), asset({ id: "a2", ref: "v2" }), asset({ id: "a3", ref: "v3" })],
      {},
      editing,
    );
    const job = { editId: "e1", assetId: "a2", shows: "El editor" };
    expect(await prepareEdit(deps, job)).toBe("prepared");
    expect(rows.get("a2")?.preparedAt).not.toBeNull();
    expect(rows.get("a3")?.preparedAt).toBeNull();
    expect(calls).toMatchObject({ completed: 0, cleared: 0, catalog: ["v2: El editor"] });
  });

  it("does not offer a file from the editor that could not be read", async () => {
    const editing = edit({ kind: "camera", stage: "editing" });
    const { deps, calls } = setup([asset({ id: "a2" })], { ffprobe: async () => null }, editing);
    expect(await prepareEdit(deps, { editId: "e1", assetId: "a2" })).toBe("failed");
    expect(calls).toMatchObject({ catalog: [], failed: [] });
  });
});

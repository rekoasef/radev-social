import type { EditFailure } from "@radev/core";
import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import type { Transcript } from "@radev/video";
import { describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { type TranscribeEditDeps, transcribeEdit } from "./transcribe";

const at = new Date("2026-12-14T12:00:00Z");

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "camera",
  brandId: null,
  name: "Packaging",
  brief: "Un video a cámara",
  facts: "",
  format: "9x16",
  voiceSource: "none",
  voiceId: null,
  stage: "transcribing",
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

const asset = (id: string, ref: string, over: Partial<EditAsset> = {}): EditAsset => ({
  id,
  editId: "e1",
  ref,
  kind: "video",
  recording: false,
  originalName: `${ref}.mp4`,
  file: `edits/e1/original/${ref}.mp4`,
  mime: "video/mp4",
  bytes: 1,
  seconds: 20,
  width: 1080,
  height: 1920,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: null,
  faces: null,
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});

const said: Transcript = {
  seconds: 20,
  phrases: [
    { start: 1, end: 2, words: [{ id: 0, word: "hola", start: 1, end: 2 }] },
    { start: 4, end: 5, words: [] },
  ],
};

function setup(
  over: { edit?: Edit; assets?: EditAsset[]; saved?: unknown; said?: Transcript } = {},
) {
  const calls = {
    heard: [] as string[],
    completed: [] as EditDocumentOut[][],
    failed: [] as EditFailure[],
  };
  const deps: TranscribeEditDeps = {
    getEdit: async () => over.edit ?? edit(),
    listAssets: async () =>
      over.assets ?? [asset("filler", "v1"), asset("rec", "v2", { recording: true })],
    currentTranscript: async () => (over.saved ? { data: over.saved } : null),
    transcribe: async (path) => {
      calls.heard.push(path);
      return over.said ?? said;
    },
    absolute: (path) => `/media/${path}`,
    complete: async (_id, documents) => {
      calls.completed.push(documents);
      return { ok: true, from: "transcribing", to: "editing" };
    },
    fail: async (_id, failure) => {
      calls.failed.push(failure);
    },
    now: () => at,
    log: createLogger({ service: "test" }, "error"),
  };
  return { deps, calls };
}

describe("transcribeEdit", () => {
  it("listens to the copy of the recording, not to the other takes", async () => {
    const { deps, calls } = setup();
    expect(await transcribeEdit(deps, { editId: "e1" })).toBe("transcribed");
    expect(calls.heard).toEqual(["/media/edits/e1/prepared/v2.mp4"]);
    expect(calls.completed).toEqual([
      [{ kind: "transcript", data: { ...said, assetId: "rec", ref: "v2" }, origin: "office" }],
    ]);
  });

  it("hears a recording once, and another one with the same name again", async () => {
    const same = setup({ saved: { ...said, assetId: "rec", ref: "v2" } });
    expect(await transcribeEdit(same.deps, { editId: "e1" })).toBe("transcribed");
    expect(same.calls.heard).toEqual([]);
    expect(same.calls.completed).toEqual([[]]);

    const other = setup({ saved: { ...said, assetId: "deleted", ref: "v2" } });
    await transcribeEdit(other.deps, { editId: "e1" });
    expect(other.calls.heard).toHaveLength(1);
  });

  it("joins several recordings in order, and only listens to the new one (C10)", async () => {
    const assets = [
      asset("rec", "v1", { recording: true }),
      asset("filler", "v2"),
      asset("rec2", "v3", { recording: true }),
    ];
    const { deps, calls } = setup({ assets, saved: { ...said, assetId: "rec", ref: "v1" } });
    expect(await transcribeEdit(deps, { editId: "e1" })).toBe("transcribed");
    expect(calls.heard).toEqual(["/media/edits/e1/prepared/v3.mp4"]);
    const joined = calls.completed[0]?.[0]?.data;
    expect(joined).toMatchObject({
      assetId: "rec",
      parts: [
        { assetId: "rec", from: 0 },
        { assetId: "rec2", from: 21 },
      ],
    });

    const again = setup({ assets, saved: joined });
    await transcribeEdit(again.deps, { editId: "e1" });
    expect(again.calls.heard).toEqual([]);
    expect(again.calls.completed).toEqual([[]]);
  });

  it("says when nobody talks, and does not offer to retry", async () => {
    const { deps, calls } = setup({ said: { seconds: 20, phrases: [] } });
    expect(await transcribeEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]).toMatchObject({ stage: "transcribing", retryable: false });
    expect(calls.completed).toEqual([]);
  });

  it("can be retried when Whisper fails", async () => {
    const { deps, calls } = setup();
    deps.transcribe = async () => {
      throw new Error("Whisper no está instalado en esta máquina.");
    };
    expect(await transcribeEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]).toMatchObject({ retryable: true });
    expect(calls.failed[0]?.message).toContain("Whisper");
  });

  it("does nothing at another stage", async () => {
    const { deps, calls } = setup({ edit: edit({ stage: "editing" }) });
    expect(await transcribeEdit(deps, { editId: "e1" })).toBe("skipped");
    expect(calls.heard).toEqual([]);
  });
});

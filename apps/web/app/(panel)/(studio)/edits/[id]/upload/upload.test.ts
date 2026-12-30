import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EDIT_UPLOAD_CHUNK_BYTES } from "@radev/core";
import { readMediaFile } from "@radev/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as finish, PUT } from "./[upload]/route";
import { POST as start } from "./route";

// The upload in parts (ADR 0037), through the real routes and real files in a temporary MEDIA_DIR.
// Only the session and the database are stand-ins.

const EDIT = "11111111-1111-4111-8111-111111111111";
const state = vi.hoisted(() => ({
  assets: [] as {
    kind: string;
    recording?: boolean;
    bytes: number;
    file: string;
    ref: string;
  }[],
  stage: "uploading",
  kind: "takes",
  queued: [] as unknown[],
}));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/jobs", () => ({
  queueEditAsset: async (job: unknown) => void state.queued.push(job),
}));
vi.mock("@/lib/edit-request", () => ({
  NOT_TAKING: "La edición ya no está recibiendo material.",
  refused: (message: string, status = 400) => Response.json({ message }, { status }),
  uploadingEdit: async () =>
    state.stage === "uploading" || state.stage === "editing"
      ? { id: EDIT, kind: state.kind, stage: state.stage, voiceSource: "elevenlabs", brandId: null }
      : Response.json({ message: "La edición ya no está recibiendo material." }, { status: 409 }),
}));
vi.mock("@radev/db", async (original) => ({
  ...(await original<typeof import("@radev/db")>()),
  editBytes: async () => state.assets.reduce((sum, asset) => sum + asset.bytes, 0),
  listEditAssets: async () => state.assets,
  addEditAsset: async (_db: unknown, input: { kind: string; bytes: number; file: string }) => {
    const n = state.assets.length + 1;
    const asset = { ...input, id: `a${n}`, ref: `v${n}` };
    state.assets.push(asset);
    return asset;
  },
}));

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "edit-upload-"));
  process.env.MEDIA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  state.assets = [];
  state.stage = "uploading";
  state.kind = "takes";
  state.queued = [];
});

const base = `http://localhost/edits/${EDIT}/upload`;
const editParams = { params: Promise.resolve({ id: EDIT }) };
const uploadParams = (upload: string) => ({ params: Promise.resolve({ id: EDIT, upload }) });

async function begin(name: string, size: number, zone = "media") {
  const response = await start(
    new Request(base, { method: "POST", body: JSON.stringify({ zone, name, size }) }),
    editParams as never,
  );
  return { response, body: (await response.json()) as Record<string, unknown> };
}

const part = (upload: string, offset: number, bytes: Uint8Array<ArrayBuffer>) =>
  PUT(
    new Request(`${base}/${upload}?offset=${offset}`, { method: "PUT", body: bytes }),
    uploadParams(upload) as never,
  );

const end = (upload: string) =>
  finish(new Request(`${base}/${upload}`, { method: "POST" }), uploadParams(upload) as never);

describe("uploading a file in parts", () => {
  const chunk = EDIT_UPLOAD_CHUNK_BYTES;
  const file = new Uint8Array(chunk * 2 + 10).map((_, i) => i % 251);

  it("puts the parts together, skips a repeated one and refuses a gap", async () => {
    const { response, body } = await begin("IMG_9611.MOV", file.length);
    expect(response.status).toBe(200);
    expect(body.chunkBytes).toBe(chunk);
    const upload = String(body.uploadId);

    expect(await (await part(upload, 0, file.slice(0, chunk))).json()).toEqual({ received: chunk });
    // The same part again (its answer was lost): nothing changes.
    expect(await (await part(upload, 0, file.slice(0, chunk))).json()).toEqual({ received: chunk });
    // A gap: the browser is told where to go on from.
    const gap = await part(upload, chunk * 2, file.slice(chunk * 2));
    expect(gap.status).toBe(409);
    expect(await gap.json()).toEqual({ received: chunk });
    // Ending before every part arrived is refused.
    expect((await end(upload)).status).toBe(409);

    await part(upload, chunk, file.slice(chunk, chunk * 2));
    await part(upload, chunk * 2, file.slice(chunk * 2));
    const done = await end(upload);
    expect(await done.json()).toEqual({ ok: true, ref: "v1" });
    const stored = state.assets[0];
    expect(stored?.file).toBe(`edits/${EDIT}/original/${upload}.mov`);
    const saved = await readMediaFile(stored?.file ?? "");
    expect(saved?.length).toBe(file.length);
    expect(saved && Buffer.compare(saved, Buffer.from(file))).toBe(0);
    // The upload is over: its parts are gone.
    expect((await end(upload)).status).toBe(404);
  });

  it("marks the recordings of an on-camera video, and takes up to four (C10)", async () => {
    expect((await begin("yo.mp4", 5, "recording")).response.status).toBe(422);
    state.kind = "camera";
    for (const name of ["sentado.mp4", "parado.mp4", "afuera.mp4", "taller.mp4"]) {
      const upload = String((await begin(name, 5, "recording")).body.uploadId);
      await part(upload, 0, new Uint8Array(5));
      await end(upload);
    }
    expect(state.assets).toHaveLength(4);
    expect(state.assets).toMatchObject(Array(4).fill({ kind: "video", recording: true }));
    expect((await begin("otra.mp4", 5, "recording")).response.status).toBe(422);
    expect((await begin("toma.mp4", 5)).response.status).toBe(200);
  });

  it("refuses a HEIC photo and a file over 500 MB before any byte arrives", async () => {
    expect((await begin("IMG_1.HEIC", 1000)).response.status).toBe(422);
    const big = await begin("drone.mov", 501 * 1024 ** 2);
    expect(big.response.status).toBe(422);
    expect(big.body.message).toMatch(/máximo es 500 MB/);
  });

  it("takes from the editor only what can be shown, and has it prepared at once (ADR 0054)", async () => {
    state.stage = "editing";
    expect((await begin("editor.png", 5)).response.status).toBe(409);
    state.kind = "camera";
    expect((await begin("tema.mp3", 5, "music")).response.status).toBe(409);
    const response = await start(
      new Request(base, {
        method: "POST",
        body: JSON.stringify({ zone: "media", name: "editor.png", size: 5, shows: "El editor" }),
      }),
      editParams as never,
    );
    const upload = String(((await response.json()) as { uploadId: string }).uploadId);
    await part(upload, 0, new Uint8Array(5));
    expect((await end(upload)).status).toBe(200);
    expect(state.queued).toEqual([{ editId: EDIT, assetId: "a1", shows: "El editor" }]);
  });

  it("refuses everything once the edit left the upload", async () => {
    const { body } = await begin("a.mp4", 10);
    state.stage = "preparing";
    expect((await part(String(body.uploadId), 0, new Uint8Array(10))).status).toBe(409);
    expect((await begin("b.mp4", 10)).response.status).toBe(409);
  });

  it("refuses a part with a bad offset or an unknown upload", async () => {
    const { body } = await begin("a.mp4", 10);
    expect((await part(String(body.uploadId), -1, new Uint8Array(5))).status).toBe(400);
    expect((await part("22222222-2222-4222-8222-222222222222", 0, new Uint8Array(5))).status).toBe(
      404,
    );
    expect((await part("not-an-id", 0, new Uint8Array(5))).status).toBe(404);
  });
});

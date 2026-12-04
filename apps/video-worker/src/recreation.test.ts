import { describe, expect, it } from "vitest";
import { video } from "./offices/harness";
import { addRecreation, type RecreationDeps } from "./recreation";

const commons = {
  id: "i07",
  title: "Louvre",
  description: "",
  date: "",
  author: "Atget",
  license: "Public domain",
  page: "https://commons.wikimedia.org/wiki/File:Louvre.jpg",
  file: "images/i07.jpg",
  width: 1280,
  height: 900,
};
const job = { videoId: "v1", file: "own/recreations/1700000000000.png" };

function setup(
  over: Partial<RecreationDeps> = {},
  stage: "script_review" | "voicing" = "script_review",
) {
  const saved: Record<string, unknown>[] = [];
  const files: string[] = [];
  const deps: RecreationDeps = {
    getVideo: async () => video({ stage }),
    images: async () => ({ candidates: [commons] }),
    saveImages: async (_id, data) => {
      saved.push(data);
    },
    read: async () => Buffer.from("png"),
    shrink: async (bytes) => bytes,
    sizeOf: () => ({ width: 1536, height: 1024 }),
    write: async (_id, path) => {
      files.push(path);
    },
    ...over,
  };
  return { deps, saved, files };
}

describe("addRecreation", () => {
  it("suma una candidata marcada, con el archivo subido y su copia chica", async () => {
    const { deps, saved, files } = setup();
    expect(await addRecreation(deps, job)).toMatchObject({ ok: true, imageId: "i08" });
    expect(files).toEqual(["images/i08.small.jpg"]);
    expect(saved[0]).toMatchObject({
      candidates: [
        { id: "i07" },
        { id: "i08", file: job.file, width: 1536, recreation: true, title: "Recreación con IA" },
      ],
    });
  });

  it("la misma subida dos veces es la misma candidata (regla 8)", async () => {
    const { deps, saved } = setup({
      images: async () => ({
        candidates: [commons, { ...commons, id: "i08", file: job.file, recreation: true }],
      }),
    });
    expect(await addRecreation(deps, job)).toMatchObject({ ok: true, imageId: "i08" });
    expect(saved).toEqual([]);
  });

  it("rechaza lo que no es una imagen y lo angosto", async () => {
    expect(await addRecreation(setup({ sizeOf: () => undefined }).deps, job)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/no es una imagen/),
    });
    const narrow = setup({ sizeOf: () => ({ width: 640, height: 480 }) });
    expect(await addRecreation(narrow.deps, job)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/640 px/),
    });
    expect(narrow.saved).toEqual([]);
  });

  it("no toca un video que ya no está en el escritorio del guion, ni uno sin el archivo", async () => {
    const moved = setup({}, "voicing");
    expect(await addRecreation(moved.deps, job)).toMatchObject({ ok: false });
    expect(moved.saved).toEqual([]);
    expect(await addRecreation(setup({ read: async () => undefined }).deps, job)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/Subila de nuevo/),
    });
  });
});

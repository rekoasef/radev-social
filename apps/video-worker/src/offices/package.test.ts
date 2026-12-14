import type { Publication, VoiceDoc } from "@radev/video";
import { describe, expect, it, vi } from "vitest";
import candidatesFixture from "../../../../packages/video/test/fixtures/mona-candidates.json";
import dossierFixture from "../../../../packages/video/test/fixtures/mona-dossier.json";
import publicationFixture from "../../../../packages/video/test/fixtures/mona-publication.json";
import scriptFixture from "../../../../packages/video/test/fixtures/mona-script.json";
import manifest from "../../../../packages/video/test/fixtures/mona-voice-manifest.json";
import { answer, failure, makeCtx, video } from "./harness";
import { createPackageOffice } from "./package";

const publication = (): Publication => structuredClone(publicationFixture);
const voice: VoiceDoc = {
  fingerprint: "f",
  voiceId: "v",
  model: "m",
  speed: null,
  characters: 1,
  fps: 30,
  totalFrames: manifest.scenes.reduce((n, s) => n + s.frames, 0),
  full: "voice/full.mp3",
  scenes: manifest.scenes.map((s, i) => ({
    index: i,
    frames: s.frames,
    text: s.text,
    audio: `voice/s${i}.wav`,
    words: `voice/s${i}.json`,
  })),
};
const docs = () => ({
  script: structuredClone(scriptFixture),
  dossier: structuredClone(dossierFixture),
  images: { candidates: structuredClone(candidatesFixture) },
  voice,
});
const small = () =>
  Object.fromEntries(
    candidatesFixture.map((c) => [`images/${c.id}.small.jpg`, new Uint8Array([1])]),
  );
const renderer = () => ({
  renderStills: vi.fn(async (_jobs: readonly { outFile: string }[]) => {}),
});

describe("package office", () => {
  it("tells the AI the channel's latest titles and thumbnails, only the first time (ADR 0038)", async () => {
    const bad = publication();
    bad.thumbnail.image = "i99";
    const { ctx, asked } = makeCtx({
      docs: docs(),
      answers: [answer(bad), answer(publication())],
      files: small(),
      recentVideos: [
        { id: "o", title: "El misterio de Anticitera", thumbnail: "2000 AÑOS", images: [] },
      ],
    });
    await createPackageOffice({ renderer: renderer() })(ctx);
    expect(asked[0]?.prompt).toContain("«El misterio de Anticitera» · miniatura: «2000 AÑOS»");
    expect(asked[1]?.prompt).not.toContain("Anticitera");
  });

  it("leaves both descriptions, the credits and both thumbnails", async () => {
    const r = renderer();
    const { ctx, files, asked } = makeCtx({
      docs: docs(),
      answers: [answer(publication(), "run-pub")],
      files: small(),
    });
    const out = await createPackageOffice({ renderer: r })(ctx);
    if (out.kind !== "done") throw new Error("debía terminar");
    const doc = out.documents[0]?.data as {
      descriptionNormal: string;
      descriptionShort: string;
      thumbnails: Record<string, string>;
    };
    expect(out.documents[0]).toMatchObject({ kind: "package", generationRunId: "run-pub" });
    expect(doc.descriptionNormal).toContain("Capítulos");
    expect(doc.descriptionShort).not.toContain("Capítulos");
    expect(doc.descriptionShort.trimEnd().endsWith("#Shorts")).toBe(true);
    expect(
      files.has("package/descripcion.txt") &&
        files.has("package/descripcion-short.txt") &&
        files.has("package/creditos.txt"),
    ).toBe(true);
    expect(r.renderStills).toHaveBeenCalledOnce();
    const jobs = r.renderStills.mock.calls[0]?.[0] as {
      outFile: string;
      props: { format: string };
    }[];
    expect(jobs.map((j) => j.outFile)).toEqual([
      "/media/videos/v1/package/miniatura-9x16.png",
      "/media/videos/v1/package/miniatura-16x9.png",
    ]);
    expect(asked[0]).toMatchObject({ task: "video.package", effort: "low" });
    expect(doc.thumbnails["16x9"]).toBe("package/miniatura-16x9.png");
  });

  it("only a Short: no chapters, the Short's description and thumbnail (ADR 0039)", async () => {
    const r = renderer();
    const { ctx, files, asked } = makeCtx({
      video: video({ formats: "9x16" }),
      docs: docs(),
      answers: [answer(publication())],
      files: small(),
    });
    const out = await createPackageOffice({ renderer: r })(ctx);
    if (out.kind !== "done") throw new Error("debía terminar");
    const doc = out.documents[0]?.data as {
      publication: Publication;
      descriptionNormal?: string;
      descriptionShort?: string;
      thumbnails: Record<string, string>;
    };
    expect(asked[0]?.prompt).toContain("Es solo un Short");
    expect(doc.publication.chapters).toEqual([]);
    expect(doc.descriptionNormal).toBeUndefined();
    expect(doc.descriptionShort?.trimEnd().endsWith("#Shorts")).toBe(true);
    expect(doc.thumbnails).toEqual({ "9x16": "package/miniatura-9x16.png" });
    expect(files.has("package/descripcion.txt")).toBe(false);
    const jobs = r.renderStills.mock.calls[0]?.[0] as { outFile: string }[];
    expect(jobs.map((j) => j.outFile)).toEqual(["/media/videos/v1/package/miniatura-9x16.png"]);
  });

  it("only 16:9: chapters, the normal description and thumbnail, no Short (ADR 0039)", async () => {
    const r = renderer();
    const { ctx, files } = makeCtx({
      video: video({ formats: "16x9" }),
      docs: docs(),
      answers: [answer(publication())],
      files: small(),
    });
    const out = await createPackageOffice({ renderer: r })(ctx);
    if (out.kind !== "done") throw new Error("debía terminar");
    const doc = out.documents[0]?.data as {
      descriptionNormal?: string;
      descriptionShort?: string;
      thumbnails: Record<string, string>;
    };
    expect(doc.descriptionNormal).toContain("Capítulos");
    expect(doc.descriptionShort).toBeUndefined();
    expect(doc.thumbnails).toEqual({ "16x9": "package/miniatura-16x9.png" });
    expect(files.has("package/descripcion-short.txt")).toBe(false);
  });

  it("reuses the publication when only the style changed, without the AI (ADR 0040)", async () => {
    const first = makeCtx({ docs: docs(), answers: [answer(publication())], files: small() });
    const made = await createPackageOffice({ renderer: renderer() })(first.ctx);
    if (made.kind !== "done") throw new Error("debía terminar");
    const before = made.documents[0]?.data;

    const again = makeCtx({
      video: video({ style: "noticiero" }),
      docs: { ...docs(), package: before },
      files: small(),
    });
    const out = await createPackageOffice({ renderer: renderer() })(again.ctx);
    expect(again.asked).toEqual([]);
    expect(out).toMatchObject({ kind: "done", documents: [{ data: before }] });

    // A note from the operator, or another script: the AI writes it again.
    const changed = docs();
    const scene = changed.script.scenes[0];
    if (!scene) throw new Error("sin escenas");
    scene.narration = `${scene.narration} Otra cosa.`;
    for (const over of [
      { video: video({ rejectionNote: "Otro título." }), docs: { ...docs(), package: before } },
      { docs: { ...changed, package: before } },
    ]) {
      const { ctx, asked } = makeCtx({ ...over, answers: [answer(publication())], files: small() });
      await createPackageOffice({ renderer: renderer() })(ctx);
      expect(asked).toHaveLength(1);
    }
  });

  it("asks again when the thumbnail uses an image the video does not show", async () => {
    const bad = publication();
    bad.thumbnail.image = "i99";
    const { ctx, asked } = makeCtx({
      docs: docs(),
      answers: [answer(bad), answer(publication(), "run-2")],
      files: small(),
    });
    const out = await createPackageOffice({ renderer: renderer() })(ctx);
    expect(out).toMatchObject({ kind: "done", documents: [{ generationRunId: "run-2" }] });
    expect(asked[1]?.prompt).toContain("no se usa en el video");
    expect(asked[1]?.images).toBeUndefined();
  });

  it("fails after 3 bad publications", async () => {
    const bad = publication();
    bad.thumbnail.image = "i99";
    const { ctx } = makeCtx({
      docs: docs(),
      answers: [answer(bad), answer(bad), answer(bad)],
      files: small(),
    });
    await expect(createPackageOffice({ renderer: renderer() })(ctx)).rejects.toThrow(
      /no pasó los controles/,
    );
  });

  it("returns Claude's limit", async () => {
    const { ctx } = makeCtx({
      docs: docs(),
      answers: [failure({ kind: "rate_limited", message: "l", retryAfterMs: null })],
      files: small(),
    });
    expect(await createPackageOffice({ renderer: renderer() })(ctx)).toEqual({
      kind: "rate_limited",
      retryAfterMs: null,
    });
  });
});

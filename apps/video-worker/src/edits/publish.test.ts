import type { EditPublishRequest } from "@radev/core";
import type { Edit, EditAsset } from "@radev/db";
import type { CoverProps } from "@radev/video";
import { describe, expect, it } from "vitest";
import type { AiRequest, EditAi } from "../ai";
import { createLogger } from "../logger";
import { type PublishEditDeps, publishEdit } from "./publish";

const asked = "2026-12-23T12:00:00.000Z";
const at = new Date(asked);
const ask = { status: "working", at: asked } as const;
const forText = (note: string | null = null): EditPublishRequest => ({
  ...ask,
  what: "text",
  note,
});
const forCover: EditPublishRequest = { ...ask, what: "cover", second: 2 };

const edit = (over: Partial<Edit> = {}) =>
  ({
    id: "e1",
    kind: "camera",
    brandId: "b1",
    name: "Bolsas",
    brief: "Las bolsas de tela.",
    facts: "Desde $12.500.",
    format: "9x16",
    voiceSource: "none",
    stage: "approved",
    publishRequest: forText(),
    originalsDeletedAt: null,
    ...over,
  }) as Edit;

const asset = {
  id: "rec",
  ref: "v1",
  kind: "video",
  recording: true,
  preparedFile: "edits/e1/prepared/v1.mp4",
  width: 1080,
  height: 1920,
  seconds: 6,
  preparedAt: at,
  problem: null,
} as EditAsset;

const words = ["bueno", "la", "bolsa", "de", "tela"].map((word, id) => ({
  id,
  word,
  start: id,
  end: id + 0.5,
}));
const documents = {
  transcript: { assetId: "rec", ref: "v1", seconds: 6, phrases: [{ start: 0, end: 5, words }] },
  plan: {
    idea: "x",
    pieces: [{ first: 1, last: 4, why: "" }],
    covers: [],
    spelling: [],
    strong: [],
    hook: "Tres diferencias",
    big: [],
    removed: [],
    doubts: [],
    assetId: "rec",
    request: null,
  },
  render: {
    file: "render/video.mp4",
    seconds: 4,
    bytes: 1,
    width: 1080,
    height: 1920,
    renderMs: 1,
    planVersion: 1,
    voiceVersion: null,
  },
};
const good = {
  title: "La bolsa que nadie tira",
  description: "La de tela se usa todos los días y desde 12.500 la tenés.",
  hashtags: ["#bolsas", "#tela", "#marca"],
};
const kit = { ...good, planVersion: 1, request: null, cover: null };
const cover = { file: "render/vieja.jpg", second: 1, title: "Otro título", planVersion: 1 };

function setup(
  over: { edit?: Partial<Edit>; answers?: unknown[]; docs?: object; files?: boolean } = {},
) {
  const requests: AiRequest<unknown>[] = [];
  const calls = {
    finished: [] as Parameters<PublishEditDeps["finish"]>[],
    rejected: [] as string[][],
    drawn: [] as { props: CoverProps; second: number; outFile: string }[],
    removed: [] as string[],
  };
  const answers = [...(over.answers ?? [good])];
  const ai: EditAi = {
    run: async <T>(_edit: unknown, request: AiRequest<T>) => {
      requests.push(request as AiRequest<unknown>);
      return {
        ok: true,
        data: request.schema.parse(answers.shift()),
        runId: `run-${requests.length}`,
      };
    },
    reject: async (_runId, problems) => {
      calls.rejected.push(problems);
    },
  };
  const docs: Record<string, unknown> = { ...documents, ...over.docs };
  const deps: PublishEditDeps = {
    getEdit: async () => edit(over.edit),
    currentDocument: async (_id, kind) => (docs[kind] ? { version: 1, data: docs[kind] } : null),
    listAssets: async () => [asset],
    brandNotes: async () => "Hablamos de vos. El 25 % de los videos, de casos.",
    brandData: async () => "Entrega en 15 días.",
    brand: async () => null,
    ai,
    exists: async () => over.files ?? true,
    remove: async (path) => {
      calls.removed.push(path);
    },
    absolute: (path) => `/media/${path}`,
    draw: async (props, second, _dir, outFile) => {
      calls.drawn.push({ props, second, outFile });
    },
    finish: async (...args) => {
      calls.finished.push(args);
      return true;
    },
    log: createLogger({ service: "test" }, "error"),
  };
  return {
    calls,
    requests,
    run: (job = asked) => publishEdit(deps, { editId: "e1", at: job }),
    result: () => calls.finished[0]?.[2],
  };
}

describe("the text to publish an edit", () => {
  it("is written from what stayed in the cut, the data and the brand", async () => {
    const t = setup();
    expect(await t.run()).toBe("written");
    expect(t.requests[0]).toMatchObject({ task: "edit.publish", guides: "package" });
    expect(t.requests[0]?.files["video.txt"]).toBe("la bolsa de tela");
    expect(t.requests[0]?.files["marca.md"]).toContain("Hablamos de vos");
    expect(t.result()).toMatchObject({ ok: true, data: { ...good, planVersion: 1, cover: null } });
  });

  it("is corrected once if it makes up a number, and not saved if it does it again", async () => {
    const invented = { ...good, title: "El 25 % la tira a la basura" };
    const fixed = setup({ answers: [invented, good] });
    expect(await fixed.run()).toBe("written");
    expect(fixed.requests[1]?.prompt).toContain("«25»");
    const wrong = setup({ answers: [invented, invented] });
    expect(await wrong.run()).toBe("failed");
    expect(wrong.calls.rejected).toHaveLength(2);
    expect(wrong.result()).toMatchObject({ ok: false });
  });

  it("changes the saved one with a note, and keeps the cover", async () => {
    const t = setup({
      edit: { publishRequest: forText("más corto") },
      docs: { publish: { ...kit, cover } },
    });
    await t.run();
    expect(t.requests[0]?.files["texto-actual.txt"]).toContain(good.title);
    expect(t.result()).toMatchObject({ ok: true, data: { request: "más corto", cover } });
  });

  it("does nothing for an older request, and says so if the video was reopened", async () => {
    const old = setup();
    expect(await old.run("2026-01-01T00:00:00.000Z")).toBe("skipped");
    expect(old.calls.finished).toEqual([]);
    expect(await setup({ edit: { stage: "editing" } }).run()).toBe("failed");
  });
});

describe("the cover of an edit", () => {
  const withKit = { publish: { ...kit, cover } };

  it("is drawn from the moment picked with the title, and replaces the old one", async () => {
    const t = setup({ edit: { publishRequest: forCover }, docs: withKit });
    expect(await t.run()).toBe("drawn");
    const [drawn] = t.calls.drawn;
    expect(drawn).toMatchObject({ second: 2, props: { title: good.title } });
    expect(drawn?.props.video.kind).toBe("camera");
    expect(drawn?.outFile).toMatch(/^\/media\/edits\/e1\/render\/portada-\w+\.jpg$/);
    expect(t.result()).toMatchObject({ ok: true, data: { cover: { title: good.title } } });
    expect(t.calls.removed).toEqual(["edits/e1/render/vieja.jpg"]);
    expect(t.requests).toEqual([]);
  });

  it.each([
    ["without a title", { docs: {} }],
    ["without the copies", { docs: withKit, files: false }],
    [
      "of a cut that was not exported",
      {
        docs: { ...withKit, render: { ...documents.render, planVersion: 9 } },
      },
    ],
  ])("is not drawn %s", async (_why, over) => {
    const t = setup({ ...over, edit: { publishRequest: forCover } });
    expect(await t.run()).toBe("failed");
    expect(t.calls.drawn).toEqual([]);
  });
});

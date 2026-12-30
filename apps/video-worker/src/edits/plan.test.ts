import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import type { EditCheckAnswer, EditPlan } from "@radev/video";
import { describe, expect, it } from "vitest";
import type { AiRequest, EditAi } from "../ai";
import { createLogger } from "../logger";
import { MAX_PLAN_FRAMES, type PlanEditDeps, planEdit } from "./plan";

const at = new Date("2026-12-09T12:00:00Z");

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "takes",
  brandId: null,
  name: "Casa",
  brief: "Un aviso de la casa. Tiene 2 piezas.",
  facts: "Pileta y parrilla.",
  format: "9x16",
  voiceSource: "elevenlabs",
  voiceId: null,
  stage: "planning",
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
  width: 1920,
  height: 1080,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: [0.2, 0.7, 1.2].map((t) => ({ at: t, file: `edits/e1/frames/${ref}/${t}.jpg` })),
  faces: null,
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});

const scene = (over: Partial<EditPlan["scenes"][number]> = {}) => ({
  asset: "v1",
  from: 0,
  seconds: 6,
  say: "La casa te espera.",
  title: "",
  chips: [],
  keepSound: false,
  why: "La más linda.",
  ...over,
});

const plan = (over: Partial<EditPlan> = {}): EditPlan => ({
  idea: "Un aviso corto.",
  scenes: [scene(), scene({ asset: "v2", say: "Tiene 2 piezas." })],
  end: { title: "Reservá", cta: "Escribinos" },
  music: { asset: null, volume: 0.2 },
  missing: [],
  discarded: [],
  questions: [],
  ...over,
});

const verdict = (ok: boolean): EditCheckAnswer => ({
  scenes: [
    { scene: 1, seen: "Una casa", ok: true, problem: "" },
    { scene: 2, seen: "Un árbol", ok, problem: ok ? "" : "No se ven las piezas." },
  ],
});

type Answer = { ok: true; data: unknown } | { ok: false; kind: "rate_limited" | "provider_error" };

function setup(
  answers: Answer[],
  over: { edit?: Edit; assets?: EditAsset[]; current?: unknown; brandColor?: unknown } = {},
) {
  const requests: AiRequest<unknown>[] = [];
  const calls = {
    completed: [] as EditDocumentOut[][],
    failed: [] as { message: string; retryable: boolean }[],
    rejected: [] as string[][],
    ffmpeg: [] as string[][],
    removed: 0,
  };
  const ai: EditAi = {
    run: async <T>(_edit: unknown, request: AiRequest<T>) => {
      requests.push(request as AiRequest<unknown>);
      const next = answers.shift();
      if (!next) throw new Error("no more answers");
      if (!next.ok) {
        return {
          ok: false,
          error:
            next.kind === "rate_limited"
              ? { kind: "rate_limited", message: "limit", retryAfterMs: null }
              : { kind: "provider_error", message: "Se cayó.", retryable: true },
        };
      }
      return { ok: true, data: request.schema.parse(next.data), runId: `run-${requests.length}` };
    },
    reject: async (_runId, problems) => {
      calls.rejected.push(problems);
    },
  };
  const deps: PlanEditDeps = {
    getEdit: async () => over.edit ?? edit(),
    listAssets: async () => over.assets ?? [asset("v1"), asset("v2")],
    currentPlan: async () => (over.current ? { version: 1, data: over.current } : null),
    brandNotes: async () => "Hablamos de vos.",
    brandColor: async () => over.brandColor ?? null,
    ai,
    complete: async (_id, documents) => {
      calls.completed.push(documents);
      return { ok: true, from: "planning", to: "editing" };
    },
    fail: async (_id, failure) => {
      calls.failed.push({ message: failure.message, retryable: failure.retryable });
    },
    absolute: (path) => `/media/${path}`,
    readFile: async () => new Uint8Array([1, 2, 3]),
    ffmpeg: async (args) => {
      calls.ffmpeg.push([...args]);
    },
    tempDir: async () => ({
      path: "/tmp/check",
      remove: async () => {
        calls.removed++;
      },
    }),
    now: () => at,
    log: createLogger({ service: "test" }, "error"),
  };
  return { deps, calls, requests };
}

describe("the AI's cut", () => {
  it("plans, checks and saves both, the check pointing at the next plan version", async () => {
    const { deps, calls, requests } = setup([
      { ok: true, data: plan() },
      { ok: true, data: verdict(false) },
    ]);
    expect(await planEdit(deps, { editId: "e1" })).toBe("planned");
    const [first, second] = requests;
    expect(first?.task).toBe("edit.plan");
    // The cut reads the operator's guides of edited takes; the check does not (ADR 0041).
    expect([first?.guides, second?.guides]).toEqual(["takes", undefined]);
    expect(first?.images).toHaveLength(6);
    expect(first?.images?.[0]?.id).toBe("v1@0.2");
    expect(Object.keys(first?.files ?? {})).toEqual([
      "CLAUDE.md",
      "pedido.txt",
      "datos.txt",
      "material.json",
    ]);
    expect(second?.task).toBe("edit.check");
    // 6 s per scene: 8 frames each, cropped from the editor's copy.
    expect(second?.images).toHaveLength(16);
    expect(calls.ffmpeg[0]).toContain("/media/edits/e1/proxy/v1.mp4");
    expect(calls.removed).toBe(1);
    const [docs] = calls.completed;
    expect(docs?.map((d) => d.kind)).toEqual(["plan", "check"]);
    expect(docs?.[0]?.data.request).toBeNull();
    expect(docs?.[1]?.data.planVersion).toBe(1);
    expect(docs?.[1]?.generationRunId).toBe("run-2");
  });

  it("gives a plan back once with the code's problems, and keeps the corrected one", async () => {
    const outside = plan({ scenes: [scene({ from: 18 }), scene({ asset: "v2" })] });
    const { deps, calls, requests } = setup([
      { ok: true, data: outside },
      { ok: true, data: plan() },
      { ok: true, data: verdict(true) },
    ]);
    expect(await planEdit(deps, { editId: "e1" })).toBe("planned");
    expect(calls.rejected[0]?.[0]).toMatch(/Escena 1: el tramo termina en el segundo 24/);
    expect(requests[1]?.prompt).toContain("Tiene estos problemas");
    expect(calls.completed[0]?.[0]?.generationRunId).toBe("run-2");
  });

  it("stops with a retry when the correction fails too", async () => {
    const invented = plan({ scenes: [scene({ say: "Por 300 dólares." }), scene({ asset: "v2" })] });
    const { deps, calls } = setup([
      { ok: true, data: invented },
      { ok: true, data: invented },
    ]);
    expect(await planEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.rejected).toHaveLength(2);
    expect(calls.failed[0]?.message).toMatch(/300 no está en lo que cargaste/);
    expect(calls.failed[0]?.retryable).toBe(true);
    expect(calls.completed).toHaveLength(0);
  });

  it("stops with a retry when the AI does not answer", async () => {
    const { deps, calls } = setup([{ ok: false, kind: "rate_limited" }]);
    expect(await planEdit(deps, { editId: "e1" })).toBe("failed");
    expect(calls.failed[0]).toEqual({
      message: "Se terminó el uso de Claude por ahora. Probá de nuevo en un rato.",
      retryable: true,
    });
  });

  it("keeps the plan when the check cannot run", async () => {
    const { deps, calls } = setup([
      { ok: true, data: plan() },
      { ok: false, kind: "provider_error" },
    ]);
    expect(await planEdit(deps, { editId: "e1" })).toBe("planned");
    expect(calls.completed[0]?.map((d) => d.kind)).toEqual(["plan"]);
  });

  it("refuses a check that skips a scene", async () => {
    const { deps, calls } = setup([
      { ok: true, data: plan() },
      { ok: true, data: { scenes: [verdict(true).scenes[0]] } },
    ]);
    await planEdit(deps, { editId: "e1" });
    expect(calls.rejected[0]).toEqual(["Falta la escena 2."]);
    expect(calls.completed[0]?.map((d) => d.kind)).toEqual(["plan"]);
  });

  it("starts the first plan with the brand's color, and a new one keeps its own (K3)", async () => {
    const soft = { temperature: 5, saturation: -25, contrast: -20, brightness: 5 };
    const answers = () => [
      { ok: true as const, data: plan() },
      { ok: true as const, data: verdict(true) },
    ];
    const first = setup(answers(), { edit: edit({ brandId: "b1" }), brandColor: soft });
    await planEdit(first.deps, { editId: "e1" });
    expect(first.calls.completed[0]?.[0]?.data.color).toMatchObject(soft);
    const again = setup(answers(), {
      edit: edit({ brandId: "b1", note: "Más corto" }),
      brandColor: soft,
      current: { ...plan(), request: null },
    });
    await planEdit(again.deps, { editId: "e1" });
    expect(again.calls.completed[0]?.[0]?.data).not.toHaveProperty("color");
  });

  it("redoes the current plan with the operator's request, and keeps the request", async () => {
    const warm = {
      temperature: 40,
      saturation: 10,
      contrast: 5,
      brightness: 0,
      greens: 0,
      blues: 0,
      reds: 0,
      whites: 0,
      light: 0,
    };
    const current = { ...plan(), request: null, color: warm };
    const { deps, calls, requests } = setup(
      [
        { ok: true, data: plan() },
        { ok: true, data: verdict(true) },
      ],
      { edit: edit({ note: "Más corto", brandId: "b1" }), current },
    );
    await planEdit(deps, { editId: "e1" });
    expect(requests[0]?.prompt).toContain("«Más corto»");
    expect(Object.keys(requests[0]?.files ?? {})).toContain("plan-actual.json");
    expect(requests[0]?.files["plan-actual.json"]).not.toContain("request");
    // The color is the operator's (K1): the AI does not see it and the new cut keeps it.
    expect(requests[0]?.files["plan-actual.json"]).not.toContain("temperature");
    expect(calls.completed[0]?.[0]?.data.color).toEqual(warm);
    expect(requests[0]?.files["marca.md"]).toBe("Hablamos de vos.");
    expect(calls.completed[0]?.[0]?.data.request).toBe("Más corto");
    expect(calls.completed[0]?.[1]?.data.planVersion).toBe(2);
  });

  it("sends at most the frame limit, and only usable takes", async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ at: i, file: `f/${i}.jpg` }));
    const { deps, requests } = setup(
      [
        { ok: true, data: plan() },
        { ok: true, data: verdict(true) },
      ],
      {
        assets: [
          asset("v1", { frames: many }),
          asset("v2", { frames: many }),
          asset("v3", { problem: "Dañado" }),
          asset("m1", { kind: "music", frames: null }),
        ],
      },
    );
    await planEdit(deps, { editId: "e1" });
    expect(requests[0]?.images?.length).toBeLessThanOrEqual(MAX_PLAN_FRAMES);
    expect(requests[0]?.images?.some((image) => image.id.startsWith("v3"))).toBe(false);
    expect(requests[0]?.files["CLAUDE.md"]).toContain("usá `m1`");
  });

  it("does nothing outside the planning stage or while paused", async () => {
    expect(
      await planEdit(setup([], { edit: edit({ stage: "editing" }) }).deps, { editId: "e1" }),
    ).toBe("skipped");
    const paused = edit({ pausedAt: at, pauseReason: "operator" });
    expect(await planEdit(setup([], { edit: paused }).deps, { editId: "e1" })).toBe("skipped");
  });
});

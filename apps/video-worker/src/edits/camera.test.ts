import type { EditFailure } from "@radev/core";
import type { Edit, EditAsset, EditDocumentOut } from "@radev/db";
import type {
  CameraCatalogAnswer,
  CameraPlanAnswer,
  CameraPlanDoc,
  EditTranscriptDoc,
} from "@radev/video";
import { joinTranscripts } from "@radev/video";
import { describe, expect, it } from "vitest";
import type { AiRequest, EditAi } from "../ai";
import { createLogger } from "../logger";
import { type PlanCameraDeps, planCameraEdit } from "./camera";

const at = new Date("2026-12-14T12:00:00Z");

const edit = (over: Partial<Edit> = {}): Edit => ({
  id: "e1",
  kind: "camera",
  brandId: null,
  name: "Packaging",
  brief: "Un video a cámara sobre las bolsas.",
  facts: "",
  format: "9x16",
  voiceSource: "none",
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
  seconds: 30,
  width: 1080,
  height: 1920,
  preparedFile: `edits/e1/prepared/${ref}.mp4`,
  frames: [0.2, 0.7].map((t) => ({ at: t, file: `edits/e1/frames/${ref}/${t}.jpg` })),
  faces: null,
  preparedAt: at,
  problem: null,
  createdAt: at,
  ...over,
});
const recording = asset("rec", "v1", { recording: true });
const filler = asset("a2", "v2", { seconds: 6 });

/** Two phrases of 12 words, one every half second. */
const transcript: EditTranscriptDoc = {
  assetId: "rec",
  ref: "v1",
  seconds: 20,
  phrases: [0, 1].map((p) => ({
    start: 1 + p * 8,
    end: 7 + p * 8,
    words: Array.from({ length: 12 }, (_, i) => ({
      id: p * 12 + i,
      word: `palabra${p * 12 + i}`,
      start: 1 + p * 8 + i / 2,
      end: 1.5 + p * 8 + i / 2,
    })),
  })),
};

const seen: CameraCatalogAnswer = {
  moments: [
    { clip: "v2", from: 0, to: 4, shows: "Tela", goesWith: [], steady: true, focus: "center" },
  ],
};
const cut = (over: Partial<CameraPlanAnswer> = {}): CameraPlanAnswer => ({
  idea: "Las bolsas.",
  pieces: [
    { first: 0, last: 11, why: "Abre." },
    { first: 12, last: 23, why: "Cierra." },
  ],
  covers: [{ first: 3, last: 6, moment: "v2.1", from: 0, link: "same", why: "La tela." }],
  spelling: [],
  strong: [],
  hook: "",
  signs: [],
  big: [],
  steps: [],
  compare: null,
  mark: null,
  panel: null,
  demos: [],
  asks: [],
  openings: [],
  closing: "",
  logoAt: null,
  look: null,
  music: { beatAt: 14, silence: null },
  camera: null,
  effects: null,
  labels: [],
  graphics: [],
  orders: [],
  color: null,
  removed: [],
  doubts: [],
  ...over,
});

function setup(
  answers: unknown[],
  over: {
    edit?: Edit;
    assets?: EditAsset[];
    documents?: Partial<Record<"transcript" | "catalog" | "plan" | "script" | "check", unknown>>;
    brandColor?: unknown;
    brandClosing?: unknown;
    brandType?: unknown;
    brandLook?: unknown;
    recentPlans?: unknown[];
    now?: () => Date;
  } = {},
) {
  const requests: AiRequest<unknown>[] = [];
  const calls = {
    saved: [] as EditDocumentOut[],
    completed: [] as EditDocumentOut[][],
    failed: [] as EditFailure[],
    rejected: [] as string[][],
    drawn: [] as number[],
  };
  const ai: EditAi = {
    run: async <T>(_edit: unknown, request: AiRequest<T>) => {
      requests.push(request as AiRequest<unknown>);
      const next = answers.shift();
      if (next === undefined) throw new Error("no more answers");
      if (next === "limit") {
        return { ok: false, error: { kind: "rate_limited", message: "limit", retryAfterMs: null } };
      }
      return { ok: true, data: request.schema.parse(next), runId: `run-${requests.length}` };
    },
    reject: async (_runId, problems) => {
      calls.rejected.push(problems);
    },
  };
  const documents = { transcript, ...over.documents };
  const deps: PlanCameraDeps = {
    getEdit: async () => over.edit ?? edit(),
    listAssets: async () => over.assets ?? [recording, filler],
    currentDocument: async (_id, kind) => {
      const data = documents[kind as keyof typeof documents];
      return data ? { version: 1, data } : null;
    },
    saveDocument: async (_id, document) => calls.saved.push(document),
    ai,
    complete: async (_id, docs) => {
      calls.completed.push(docs);
      return { ok: true, from: "planning", to: "editing" };
    },
    fail: async (_id, failure) => {
      calls.failed.push(failure);
    },
    absolute: (path) => `/media/${path}`,
    readFile: async () => new Uint8Array([1]),
    frameAt: async () => new Uint8Array([2]),
    brandStyle: async () => null,
    drawGraphic: async (props, frames) => {
      calls.drawn.push(props.graphic.elements.length);
      return frames.map(() => new Uint8Array([3]));
    },
    brandColor: async () => over.brandColor ?? null,
    brandClosing: async () => over.brandClosing ?? null,
    brandType: async () => over.brandType ?? null,
    brandLook: async () => over.brandLook ?? null,
    recentPlans: async () => over.recentPlans ?? [],
    now: over.now ?? (() => at),
    log: createLogger({ service: "test" }, "error"),
  };
  return { requests, calls, run: () => planCameraEdit(deps, { editId: "e1" }) };
}

const planOf = (calls: { completed: EditDocumentOut[][] }) =>
  calls.completed[0]?.find((d) => d.kind === "plan");

/** One text that comes in with the graphic. */
const drawing = (text: string) => ({
  panel: "dark",
  elements: [
    {
      kind: "box",
      x: 40,
      y: 40,
      width: 920,
      height: 420,
      round: 20,
      fill: "card",
      stroke: null,
      strokeWidth: 0,
      enter: { on: null, after: 0, how: "fade" },
      exit: null,
      moves: [],
      loop: "none",
    },
    {
      kind: "text",
      text,
      x: 500,
      y: 250,
      size: 100,
      align: "middle",
      color: "white",
      face: "title",
      count: false,
      enter: { on: null, after: 0, how: "pop" },
      exit: null,
      moves: [],
      loop: "none",
    },
  ],
});
const brief = {
  at: 14,
  until: 20,
  x: 0.5,
  y: 0.2,
  width: 0.86,
  ratio: 0.5,
  shows: "Una palabra grande.",
  why: "Se entiende mejor.",
};

describe("the graphics the AI draws (ADR 0053, D5)", () => {
  const graphicsOf = (t: ReturnType<typeof setup>) =>
    (planOf(t.calls)?.data as CameraPlanDoc | undefined)?.graphics;

  it("draws the moment, looks at it drawn, and keeps it if it is good", async () => {
    const look = { good: true, problems: [], design: null };
    const t = setup([seen, cut({ graphics: [brief] }), drawing("palabra15"), look]);
    expect(await t.run()).toBe("planned");
    expect(t.requests[2]?.files?.["momento.json"]).toContain("palabra20");
    expect(t.requests[3]?.images).toHaveLength(3);
    expect(t.calls.drawn).toEqual([2]);
    expect(graphicsOf(t)).toMatchObject([{ at: 14, design: drawing("palabra15") }]);
  });

  it("gives back what nobody said, and leaves it out if it insists", async () => {
    const look = { good: true, problems: [], design: null };
    const t = setup([
      seen,
      cut({ graphics: [brief] }),
      drawing("Ahorrás 40%"),
      drawing("Ahorrás 30%"),
      look,
    ]);
    expect(await t.run()).toBe("planned");
    expect(t.calls.rejected[0]?.join(" ")).toContain("40");
    expect(graphicsOf(t)).toEqual([]);
    const plan = planOf(t.calls)?.data as CameraPlanDoc | undefined;
    expect(plan?.doubts.at(-1)).toContain("No salió un gráfico");
  });

  it("a graphic that fails does not stop the video", async () => {
    const t = setup([seen, cut({ graphics: [brief] }), "limit"]);
    expect(await t.run()).toBe("planned");
    expect(graphicsOf(t)).toEqual([]);
  });

  it("without time left, what is not drawn is left out and the cut goes on", async () => {
    let minutes = 0;
    const now = () => new Date(at.getTime() + 60_000 * 10 * minutes++);
    const t = setup([seen, cut({ graphics: [brief] }), drawing("Ahorrás")], { now });
    expect(await t.run()).toBe("planned");
    expect(graphicsOf(t)).toEqual([]);
  });

  it("keeps the drawing when the same thing is asked for again", async () => {
    const first = setup([
      seen,
      cut({ graphics: [brief] }),
      drawing("palabra15"),
      { good: true, problems: [], design: null },
    ]);
    await first.run();
    const catalog = first.calls.saved[0]?.data;
    const plan = planOf(first.calls)?.data;
    const again = setup([cut({ graphics: [{ ...brief, y: 0.3 }] })], {
      edit: edit({ note: "Bajá el gráfico." }),
      documents: { catalog, plan },
    });
    expect(await again.run()).toBe("planned");
    expect(again.requests).toHaveLength(1);
    expect(graphicsOf(again)).toMatchObject([{ y: 0.3, design: drawing("palabra15") }]);
  });
});

describe("planCameraEdit", () => {
  it("gives the cut the script the person recorded from, as what they meant to say", async () => {
    const script = {
      seconds: 30,
      request: null,
      parts: [
        { kind: "hook", text: "Tu remera se rompe antes del torneo." },
        { kind: "point", text: "Usamos algodón peinado." },
        { kind: "close", text: "Escribinos." },
      ],
    };
    const t = setup([seen, cut()], { documents: { script } });
    expect(await t.run()).toBe("planned");
    expect(t.requests[1]?.files?.["guion.txt"]).toBe(
      "Duración pensada: 30 s\n\nGANCHO:\nTu remera se rompe antes del torneo.\n\nPUNTO 1:\nUsamos algodón peinado.\n\nCIERRE:\nEscribinos.",
    );
    expect(t.requests[1]?.files?.["CLAUDE.md"]).toContain("es lo que PENSABA decir");
    expect(t.requests[1]?.prompt).toContain("`guion.txt`");
  });

  it("cuts as before when there was no script", async () => {
    const t = setup([seen, cut()]);
    await t.run();
    expect(t.requests[1]?.files?.["guion.txt"]).toBeUndefined();
    expect(t.requests[1]?.files?.["CLAUDE.md"]).not.toContain("guion");
    expect(t.requests[1]?.prompt).not.toContain("guion");
  });

  it("looks at the takes, keeps what they show, and then cuts", async () => {
    const t = setup([seen, cut()]);
    expect(await t.run()).toBe("planned");
    expect(t.requests[0]?.images?.map((i) => i.id)).toEqual(["v2@0.2", "v2@0.7"]);
    expect(t.calls.saved).toMatchObject([
      { kind: "catalog", generationRunId: "run-1", data: { moments: [{ id: "v2.1" }] } },
    ]);
    expect(t.requests[1]?.images?.[0]?.note).toBe("grabación, segundo 0.2");
    expect(t.requests[1]?.files?.["transcripcion.txt"]).toContain("12:palabra12@9.0");
    expect(planOf(t.calls)).toMatchObject({
      generationRunId: "run-2",
      data: { assetId: "rec", covers: [{ asset: "v2" }] },
    });
  });

  it("without other takes, cuts in one request and always shows the person", async () => {
    const t = setup([cut({ covers: [] })], { assets: [recording] });
    expect(await t.run()).toBe("planned");
    expect(t.requests).toHaveLength(1);
    // It still sees the person: what they point at, where they are (ADR 0053, D2).
    expect(t.requests[0]?.images?.map((i) => i.id)).toEqual(["grabacion@0.2", "grabacion@0.7"]);
    expect(t.calls.saved).toEqual([]);
  });

  it("a change keeps the catalog and works on the cut there was", async () => {
    const first = setup([seen, cut()]);
    await first.run();
    const t = setup([cut({ pieces: [{ first: 0, last: 23, why: "" }] }), cut()], {
      edit: edit({ note: "Sacá el saludo" }),
      documents: { catalog: first.calls.saved[0]?.data, plan: planOf(first.calls)?.data },
    });
    expect(await t.run()).toBe("planned");
    expect(t.requests[0]?.prompt).toContain("Sacá el saludo");
    expect(t.requests[0]?.files?.["plan-actual.json"]).toContain('"moment": "v2.1"');
    // The first answer crossed a pause: it went back with what was wrong.
    expect(t.calls.rejected[0]?.[0]).toContain("un solo tramo");
    expect(t.requests[1]?.prompt).toContain("un solo tramo");
    expect(planOf(t.calls)?.data).toMatchObject({ request: "Sacá el saludo" });
  });

  it("starts over when the recording is another one", async () => {
    const first = setup([seen, cut()]);
    await first.run();
    const t = setup([cut()], {
      documents: {
        catalog: first.calls.saved[0]?.data,
        plan: { ...planOf(first.calls)?.data, assetId: "old" },
      },
    });
    expect(await t.run()).toBe("planned");
    expect(t.requests[0]?.files?.["plan-actual.json"]).toBeUndefined();
  });

  it("keeps the talk when only a take stays wrong, and fails when the talk is", async () => {
    const wrong = { first: 3, last: 6, moment: "v9.9", from: 0, link: "same" as const, why: "" };
    const t = setup([seen, cut({ covers: [wrong] }), cut({ covers: [wrong] })]);
    expect(await t.run()).toBe("planned");
    expect(planOf(t.calls)?.data).toMatchObject({ covers: [] });

    const short = cut({ pieces: [{ first: 0, last: 3, why: "" }], covers: [] });
    const bad = setup([seen, short, short]);
    expect(await bad.run()).toBe("failed");
    expect(bad.calls.failed[0]).toMatchObject({ stage: "planning", retryable: true });
    expect(bad.calls.completed).toEqual([]);
  });

  it("asks once to take the filler out of a first cut, and never loses a good one for it (ADR 0054)", async () => {
    const filled = {
      ...transcript,
      phrases: transcript.phrases.map((p) => ({
        ...p,
        words: p.words.map((w) => (w.id === 0 ? { ...w, word: "Bueno," } : w)),
      })),
    };
    const documents = { transcript: filled };
    const tight = cut({
      pieces: [
        { first: 1, last: 11, why: "Sin la muletilla." },
        { first: 12, last: 23, why: "Cierra." },
      ],
    });
    const t = setup([seen, cut(), tight], { documents });
    expect(await t.run()).toBe("planned");
    expect(t.calls.rejected).toEqual([[expect.stringContaining("muletilla")]]);
    expect(planOf(t.calls)?.data).toMatchObject({ pieces: [{ first: 1 }, { first: 12 }] });

    // Shorter but broken, or no answer: the first one was good.
    const broken = cut({ pieces: [{ first: 1, last: 3, why: "" }], covers: [] });
    for (const second of [broken, "limit"]) {
      const kept = setup([seen, cut(), second], { documents });
      expect(await kept.run()).toBe("planned");
      expect(planOf(kept.calls)?.data).toMatchObject({ pieces: [{ first: 0 }, { first: 12 }] });
    }

    // What the client asked to change is not a reason to take away more of what they say.
    const change = setup([seen, cut()], { documents, edit: edit({ note: "Otra música" }) });
    expect(await change.run()).toBe("planned");
    expect(change.calls.rejected).toEqual([]);
  });

  it("asks again for a number nobody said, and leaves that text out if it stays", async () => {
    const invented = cut({ hook: "Tu bolsa por 500", closing: "Hecha a mano" });
    const t = setup([seen, invented, invented]);
    expect(await t.run()).toBe("planned");
    expect(t.requests[2]?.prompt).toContain("ese número no se dice en el video");
    expect(planOf(t.calls)?.data).toMatchObject({ hook: null, closing: "Hecha a mano" });
  });

  it("asks again for a list of steps over the signs, and leaves the list out if it stays (C6a)", async () => {
    const both = cut({
      signs: [{ at: 4, text: "1. La tela" }],
      steps: [
        { at: 2, text: "Tela" },
        { at: 5, text: "Corte" },
        { at: 8, text: "Costura" },
      ],
    });
    const t = setup([seen, both, both]);
    expect(await t.run()).toBe("planned");
    expect(t.requests[2]?.prompt).toContain("se pisan con los carteles");
    expect(planOf(t.calls)?.data).toMatchObject({ steps: [], signs: [{ at: 4 }] });
  });

  it("asks again for a comparison over the signs, and leaves it out if it stays (C6b)", async () => {
    const both = cut({
      signs: [{ at: 4, text: "1. La tela" }],
      compare: {
        a: { at: 2, text: "Esta", moment: "v2.1" },
        b: { at: 6, text: "Esta otra", moment: null },
        versus: null,
      },
    });
    const t = setup([seen, both, both]);
    expect(await t.run()).toBe("planned");
    expect(t.requests[2]?.prompt).toContain("La comparación: se pisa");
    expect(planOf(t.calls)?.data).toMatchObject({ compare: null, signs: [{ at: 4 }] });
  });

  it("asks where the circle goes on the frame of its take, and keeps it without a place if not found (C6c)", async () => {
    const circled = cut({ mark: { at: 4, what: "la tela" } });
    const box = { x: 0.4, y: 0.5, w: 0.2, h: 0.1 };
    const t = setup([seen, circled, { found: true, ...box }]);
    expect(await t.run()).toBe("planned");
    const ask = t.requests[2];
    expect(ask?.files["CLAUDE.md"]).toContain("Dónde está");
    // Only the cut reads the operator's guides (ADR 0041): not the takes' notes nor the circle.
    expect(t.requests.map((r) => r.guides)).toEqual([undefined, "camera", undefined]);
    expect(ask?.prompt).toContain("la tela");
    // The take starts on word 3 at its second 0: word 4 is half a second in, nearest frame 0.7.
    expect(ask?.images?.map((i) => i.id)).toEqual(["v2@0.7"]);
    expect(planOf(t.calls)?.data).toMatchObject({ mark: { at: 4, box } });

    const lost = setup([seen, circled, { found: false, x: 0, y: 0, w: 0, h: 0 }]);
    expect(await lost.run()).toBe("planned");
    const plan = planOf(lost.calls)?.data as { mark: unknown; doubts: string[] };
    expect(plan.mark).toMatchObject({ at: 4, box: null });
    expect(plan.doubts.at(-1)).toContain("no lo encontró");

    const failed = setup([seen, circled, "limit"]);
    expect(await failed.run()).toBe("planned");
    expect(planOf(failed.calls)?.data).toMatchObject({ mark: { box: null } });
  });

  it("starts the first cut with the brand's color, if valid (K3)", async () => {
    const warm = { temperature: 40, saturation: 10, contrast: 5, brightness: 0 };
    const branded = edit({ brandId: "b1" });
    const t = setup([seen, cut()], { edit: branded, brandColor: warm });
    expect(await t.run()).toBe("planned");
    expect(planOf(t.calls)?.data).toMatchObject({ color: { ...warm, greens: 0, whites: 0 } });
    const wrong = setup([seen, cut()], { edit: branded, brandColor: { temperature: 900 } });
    await wrong.run();
    expect(planOf(wrong.calls)?.data).not.toHaveProperty("color");
    const without = setup([seen, cut()], { brandColor: warm });
    await without.run();
    expect(planOf(without.calls)?.data).not.toHaveProperty("color");
  });

  it("ends the first cut with the brand's phrase and keeps the AI's aside (ADR 0046)", async () => {
    const branded = edit({ brandId: "b1" });
    const brandClosing = "Escribinos por WhatsApp";
    const answer = () => cut({ closing: "Se nota la calidad" });
    const first = setup([seen, answer()], { edit: branded, brandClosing });
    expect(await first.run()).toBe("planned");
    const plan = planOf(first.calls)?.data;
    expect(plan).toMatchObject({
      closing: brandClosing,
      brandClosing,
      aiClosing: "Se nota la calidad",
    });

    // A new cut keeps the video's phrase, even if the brand's changed since; the AI sees its own.
    const again = setup([seen, answer()], {
      edit: branded,
      brandClosing: "Otra frase",
      documents: { plan },
    });
    await again.run();
    expect(planOf(again.calls)?.data).toMatchObject({ closing: brandClosing });
    const seenPlan = again.requests.map((r) => r.files?.["plan-actual.json"]).find(Boolean);
    expect(seenPlan).toContain("Se nota la calidad");
    expect(seenPlan).not.toContain(brandClosing);

    const own = setup([seen, answer()], {
      edit: branded,
      brandClosing,
      documents: { plan: { ...(plan as object), closing: "La mía" } },
    });
    await own.run();
    expect(planOf(own.calls)?.data).toMatchObject({ closing: "Se nota la calidad", brandClosing });
  });

  it("starts with the brand's types, and a new cut keeps the video's (ADR 0047)", async () => {
    const branded = edit({ brandId: "b1" });
    const typeOf = async (over: Parameters<typeof setup>[1]) => {
      const t = setup([seen, cut()], { edit: branded, ...over });
      await t.run();
      return (planOf(t.calls)?.data as { type?: string } | undefined)?.type;
    };
    expect(await typeOf({})).toBe("impact");
    expect(await typeOf({ brandType: "poster" })).toBe("poster");
    expect(await typeOf({ brandType: "made-up" })).toBe("impact");
    const t = setup([seen, cut()], { edit: branded });
    await t.run();
    const plan = planOf(t.calls)?.data as object;
    const again = { brandType: "poster", documents: { plan: { ...plan, type: "street" } } };
    expect(await typeOf(again)).toBe("street");
    // So does how they come in (ADR 0048).
    const moved = setup([seen, cut()], {
      edit: branded,
      documents: { plan: { ...plan, motion: "typewriter" } },
    });
    await moved.run();
    expect(planOf(moved.calls)?.data).toMatchObject({ motion: "typewriter" });
    const { type: _none, ...before } = plan as { type?: string };
    expect(await typeOf({ brandType: "poster", documents: { plan: before } })).toBeUndefined();
  });

  it("the first cut chooses a look the last videos did not have, and only that one (ADR 0052)", async () => {
    const look = {
      style: "sober",
      type: "editorial",
      motion: "letters",
      kit: "film",
      transition: "blur",
      track: "calm",
      asked: false,
      why: "Habla bajo y de algo delicado.",
    };
    const first = setup([seen, cut({ look })], { edit: edit({ brandId: "b1" }) });
    await first.run();
    expect(first.requests[1]?.files?.["look.json"]).toContain("Editorial");
    expect(first.requests[1]?.files?.["CLAUDE.md"]).toContain("`look.json`");
    const plan = planOf(first.calls)?.data as object;
    expect(plan).toMatchObject({
      style: "sober",
      type: "editorial",
      motion: "letters",
      sound: { kit: "film", track: "calm" },
      transition: "blur",
      movement: "none",
      look: { why: "Habla bajo y de algo delicado." },
    });

    // The brand's next video cannot look the same, even if the AI says so.
    const next = setup([seen, cut({ look })], { recentPlans: [plan, { broken: true }] });
    await next.run();
    const other = planOf(next.calls)?.data as { type: string; look: { why: null } };
    expect(other.type).not.toBe("editorial");
    expect(other).toMatchObject({ look: { why: null } });
    expect((other as { style?: string }).style).not.toBe("sober");

    // With a look fixed for the brand (ADR 0054), that one: whatever the AI says or was used.
    const { why: _why, ...kept } = (plan as { look: { why: string } }).look;
    const fixed = setup([seen, cut({ look: { ...look, style: "energetic" } })], {
      edit: edit({ brandId: "b1" }),
      brandLook: kept,
      recentPlans: [plan],
    });
    await fixed.run();
    expect(planOf(fixed.calls)?.data).toMatchObject({
      style: "sober",
      type: "editorial",
      sound: { kit: "film", track: "calm" },
      look: { why: "Es el estilo fijo de la marca." },
    });

    // Made again, by a note or by the check, it keeps the look, with what the operator changed.
    const again = setup(
      [cut({ covers: [], look: { ...look, style: "energetic", type: "poster" } })],
      {
        edit: edit({ note: "Más corto" }),
        assets: [recording],
        documents: { plan: { ...plan, covers: [], type: "street" } },
      },
    );
    await again.run();
    expect(again.requests[0]?.files?.["look.json"]).toBeUndefined();
    expect(planOf(again.calls)?.data).toMatchObject({
      style: "sober",
      type: "street",
      transition: "blur",
      movement: "none",
      look: { type: "editorial", why: "Habla bajo y de algo delicado." },
    });
  });

  it("the AI decides the camera; a cut from before keeps its own (ADR 0053, D3)", async () => {
    const move = {
      at: 12,
      zoom: 1.3,
      arrive: "cut" as const,
      until: null,
      point: null,
      feel: "still" as const,
      why: "Cambia de idea.",
    };
    const first = setup([seen, cut({ camera: [move] })]);
    await first.run();
    const plan = planOf(first.calls)?.data as object;
    expect(plan).toMatchObject({ camera: [move] });
    // A decision that cannot be goes out alone, after asking once more.
    const wrong = () => cut({ camera: [move, { ...move, at: 99 }] });
    const bad = setup([seen, wrong(), wrong()]);
    await bad.run();
    expect(bad.calls.rejected).toHaveLength(2);
    expect(planOf(bad.calls)?.data).toMatchObject({ camera: [move] });
    // No answer: still in a first cut, the one it had in the next ones, and none in one from before.
    const none = setup([seen, cut()]);
    await none.run();
    expect(planOf(none.calls)?.data).toMatchObject({ camera: [] });
    const again = async (before: object) => {
      const t = setup([cut({ covers: [] })], {
        edit: edit({ note: "Más corto" }),
        assets: [recording],
        documents: { plan: { ...before, covers: [] } },
      });
      await t.run();
      return planOf(t.calls)?.data as { camera?: unknown };
    };
    expect(await again(plan)).toMatchObject({ camera: [move] });
    const { camera: _camera, ...old } = plan as { camera?: unknown };
    expect((await again(old)).camera).toBeUndefined();
  });

  it("the AI decides the effects one by one; a cut from before keeps its rule (ADR 0053, D3)", async () => {
    const effect = { at: 12, kind: "blur" as const, why: "Cambia de tema." };
    const first = setup([seen, cut({ effects: [effect] })]);
    await first.run();
    const plan = planOf(first.calls)?.data as object;
    expect(plan).toMatchObject({ effects: [effect] });
    const wrong = () => cut({ effects: [effect, { ...effect, at: 15 }] });
    const bad = setup([seen, wrong(), wrong()]);
    await bad.run();
    expect(bad.calls.rejected).toHaveLength(2);
    expect(planOf(bad.calls)?.data).toMatchObject({ effects: [effect] });
    const again = async (before: object) => {
      const t = setup([cut({ covers: [] })], {
        edit: edit({ note: "Más corto" }),
        assets: [recording],
        documents: { plan: { ...before, covers: [] } },
      });
      await t.run();
      const saved = planOf(t.calls)?.data as { effects?: unknown } | undefined;
      return saved?.effects;
    };
    expect(await again(plan)).toEqual([effect]);
    const { effects: _effects, ...old } = plan as { effects?: unknown };
    expect(await again(old)).toBeUndefined();
  });

  it("looks at the finger when they say «acá», and the text goes where it points (ADR 0053, D3)", async () => {
    const pointing = {
      at: 12,
      shows: "Señala a la izquierda.",
      finger: { base: { x: 340, y: 500 }, tip: { x: 253, y: 500 } },
    };
    const words = transcript.phrases.map((p) => ({
      ...p,
      words: p.words.map((w) => (w.id === 12 ? { ...w, word: "acá" } : w)),
    }));
    const label = {
      at: 12,
      until: null,
      text: "acá",
      x: 0.7,
      y: 0.3,
      size: "medium" as const,
      why: "",
    };
    const plan = cut({ covers: [], labels: [label] });
    const documents = { transcript: { ...transcript, phrases: words } };
    const t = setup([{ words: [pointing] }, plan], { assets: [recording], documents });
    await t.run();
    expect(t.requests[0]?.images).toHaveLength(2);
    expect(t.requests[1]?.files?.["senala.json"]).toContain("Señala a la izquierda.");
    const saved = planOf(t.calls)?.data as { labels: { x: number; y: number }[] };
    expect(saved.labels).toMatchObject([{ x: 0.15, y: 0.5 }]);
  });

  it("a free text says what was said or written; the check does not rewrite the texts (ADR 0053, D3)", async () => {
    const label = {
      at: 12,
      until: null,
      text: "Gastos claros",
      x: 0.2,
      y: 0.3,
      size: "medium" as const,
      why: "Lo pediste acá.",
    };
    const invented = () => cut({ labels: [label] });
    const bad = setup([seen, invented(), invented()]);
    await bad.run();
    expect(bad.calls.rejected[0]?.[0]).toContain("Gastos claros");
    expect(planOf(bad.calls)?.data).toMatchObject({ labels: [] });
    const good = setup([seen, cut({ labels: [label] })], {
      edit: edit({ brief: "Donde señalo poné: gastos claros" }),
    });
    await good.run();
    const plan = planOf(good.calls)?.data as object;
    expect(plan).toMatchObject({ labels: [label] });

    // Sent back by the check after a change the client asked for: what it says stays.
    const check = {
      planVersion: 1,
      round: 1,
      done: ["image"],
      problems: [{ office: "image", second: 1, what: "Se tapa.", fix: "Acortalo.", serious: true }],
      verdict: "back",
    };
    const back = setup([cut({ covers: [], labels: [], hook: "" })], {
      assets: [recording],
      documents: {
        plan: { ...plan, covers: [], request: "Poné gastos claros" },
        check,
      },
    });
    await back.run();
    expect(planOf(back.calls)?.data).toMatchObject({ labels: [label] });
  });

  it("leaves the AI's end without a brand's phrase, and in edits from before (ADR 0046)", async () => {
    const branded = edit({ brandId: "b1" });
    const answer = () => cut({ closing: "Se nota la calidad" });
    const none = setup([seen, answer()], { edit: branded });
    await none.run();
    const plan = planOf(none.calls)?.data;
    expect(plan).toMatchObject({ closing: "Se nota la calidad" });
    expect(plan).not.toHaveProperty("brandClosing");
    const before = setup([seen, answer()], {
      edit: branded,
      brandClosing: "Escribinos",
      documents: { plan },
    });
    await before.run();
    expect(planOf(before.calls)?.data).toMatchObject({ closing: "Se nota la calidad" });
    const wrong = setup([seen, answer()], { edit: branded, brandClosing: "x".repeat(81) });
    await wrong.run();
    expect(planOf(wrong.calls)?.data).toMatchObject({ closing: "Se nota la calidad" });
  });

  it("cuts several recordings as one, telling the AI which is which (C10)", async () => {
    const second = { ...recording, id: "rec2", ref: "v9" };
    const joined = joinTranscripts([
      { assetId: transcript.assetId, ref: transcript.ref, transcript },
      { assetId: "rec2", ref: "v9", transcript },
    ]);
    const t = setup([seen, cut()], {
      assets: [recording, filler, second],
      documents: { transcript: joined },
    });
    expect(await t.run()).toBe("planned");
    const files = t.requests[1]?.files;
    expect(files?.["transcripcion.txt"]).toContain("## Grabación 2 (v9)");
    expect(files?.["CLAUDE.md"]).toContain("varias grabaciones");
    expect(planOf(t.calls)?.data).toMatchObject({
      assetId: recording.id,
      recordings: [recording.id, "rec2"],
    });
    // Heard before the second one was uploaded: not the transcript of these files.
    const old = setup([seen, cut()], { assets: [recording, filler, second] });
    expect(await old.run()).toBe("failed");
  });

  it("keeps the operator's color and style when the cut is made again (K1, C9)", async () => {
    const first = setup([seen, cut()]);
    await first.run();
    const cold = {
      temperature: -35,
      saturation: -5,
      contrast: 5,
      brightness: 0,
      greens: 0,
      blues: 0,
      reds: 0,
      whites: 0,
    };
    const before = { ...(planOf(first.calls)?.data as object), color: cold, style: "sober" };
    const t = setup([cut()], {
      edit: edit({ note: "Más corto" }),
      documents: { catalog: first.calls.saved[0]?.data, plan: before },
    });
    expect(await t.run()).toBe("planned");
    // The AI sees it (ADR 0053, D1) and answering without one keeps it.
    expect(t.requests[0]?.files["plan-actual.json"]).toContain('"temperature": -35');
    expect(planOf(t.calls)?.data).toMatchObject({ color: cold, style: "sober" });
  });

  it("puts the color the recording asked for, over the brand's and the operator's (ADR 0053, D1)", async () => {
    const lit = { temperature: 0, saturation: 0, contrast: 5, brightness: 20, light: 0 };
    const branded = edit({ brandId: "b1" });
    const warm = { temperature: 40, saturation: 10, contrast: 5, brightness: 0 };
    const t = setup([seen, cut({ color: lit })], { edit: branded, brandColor: warm });
    expect(await t.run()).toBe("planned");
    expect(planOf(t.calls)?.data).toMatchObject({ color: { ...lit, greens: 0 } });

    // Made again: the operator's strong color answered back within ±60 stays exact; a new one wins.
    const strong = { ...lit, temperature: 90, greens: 30, blues: 0, reds: 0, whites: 0 };
    const before = { ...(planOf(t.calls)?.data as object), color: strong };
    const documents = { catalog: t.calls.saved[0]?.data, plan: before };
    const echoed = { ...lit, temperature: 60 };
    const same = setup([cut({ color: echoed })], { edit: edit({ note: "Más corto" }), documents });
    await same.run();
    expect(planOf(same.calls)?.data).toMatchObject({ color: strong });
    const brighter = { ...echoed, light: 45 };
    const changed = setup([cut({ color: brighter })], {
      edit: edit({ note: "Más luz" }),
      documents,
    });
    await changed.run();
    expect(planOf(changed.calls)?.data).toMatchObject({ color: { ...brighter, greens: 0 } });
  });

  it("keeps the sound's settings, not where the beat goes, when the cut is made again (C4c, ADR 0050)", async () => {
    const first = setup([seen, cut()]);
    await first.run();
    const made = planOf(first.calls)?.data as { sound: { beatAt: number | null } };
    const mine = { music: false, volume: 0.2, effects: true, takes: false, kit: "film" };
    const t = setup([cut()], {
      edit: edit({ note: "Más corto" }),
      documents: {
        catalog: first.calls.saved[0]?.data,
        plan: { ...made, sound: { ...made.sound, ...mine, beatAt: 9999 } },
      },
    });
    expect(await t.run()).toBe("planned");
    expect(planOf(t.calls)?.data).toMatchObject({
      sound: { ...mine, beatAt: made.sound.beatAt },
    });
  });

  it("corrects only what the check sent back, of this very cut (ADR 0051)", async () => {
    const first = setup([seen, cut()]);
    await first.run();
    const plan = planOf(first.calls)?.data;
    const problem = {
      office: "image",
      second: 4,
      what: "El cartel tapa la boca.",
      fix: "Sacalo.",
      serious: true,
    };
    const check = {
      planVersion: 1,
      round: 1,
      done: ["image"],
      problems: [problem],
      verdict: "back",
    };
    const again = (over: { check: object; note?: string }) =>
      setup([cut()], {
        edit: edit({ note: over.note ?? null }),
        documents: { catalog: first.calls.saved[0]?.data, plan, check: over.check },
      });
    const back = again({ check });
    expect(await back.run()).toBe("planned");
    expect(back.requests[0]?.prompt).toContain("En 0:04: El cartel tapa la boca. → Sacalo.");
    // The review of another cut, or a new request of the operator: nothing of it is corrected.
    for (const other of [{ check: { ...check, planVersion: 2 } }, { check, note: "Más corto" }]) {
      const t = again(other);
      await t.run();
      expect(t.requests[0]?.prompt).not.toContain("tapa la boca");
    }
  });

  it("keeps the place of the circle on the same word when the cut is made again", async () => {
    const circled = cut({ mark: { at: 4, what: "la tela" } });
    const box = { x: 0.4, y: 0.5, w: 0.2, h: 0.1 };
    const first = setup([seen, circled, { found: true, ...box }]);
    await first.run();
    const t = setup([circled], {
      edit: edit({ note: "Más corto" }),
      documents: { catalog: first.calls.saved[0]?.data, plan: planOf(first.calls)?.data },
    });
    expect(await t.run()).toBe("planned");
    // One request, the cut: nobody looks for the circle again.
    expect(t.requests).toHaveLength(1);
    expect(planOf(t.calls)?.data).toMatchObject({ mark: { at: 4, box } });
  });

  it("says when the use of Claude ran out, keeping the catalog already made", async () => {
    const t = setup([seen, "limit"]);
    expect(await t.run()).toBe("failed");
    expect(t.calls.saved).toHaveLength(1);
    expect(t.calls.failed[0]?.message).toContain("uso de Claude");
  });

  it("does nothing out of its stage, and needs the transcript of this recording", async () => {
    expect(await setup([], { edit: edit({ stage: "editing" }) }).run()).toBe("skipped");
    const t = setup([], { documents: { transcript: { ...transcript, assetId: "old" } } });
    expect(await t.run()).toBe("failed");
    expect(t.calls.failed[0]?.retryable).toBe(false);
  });
});

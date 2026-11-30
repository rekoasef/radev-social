// Videos largos (ADR 0034): Investigación con índice y un dossier por capítulo, Guion por capítulo,
// y lo hecho se guarda (un corte sigue desde ahí).

import { SAMPLE_RATE, type TtsRequest, type TtsResult, type TtsWord } from "@radev/ai";
import {
  type ChapterDraft,
  type Dossier,
  draftDocSchema,
  joinChapters,
  mergeDossiers,
  type Outline,
  type Script,
} from "@radev/video";
import { describe, expect, it, vi } from "vitest";
import candidatesFixture from "../../../../packages/video/test/fixtures/mona-candidates.json";
import dossierFixture from "../../../../packages/video/test/fixtures/mona-dossier.json";
import publicationFixture from "../../../../packages/video/test/fixtures/mona-publication.json";
import scriptFixture from "../../../../packages/video/test/fixtures/mona-script.json";
import { OfficeFailure } from "../office";
import { answer, failure, makeCtx, video } from "./harness";
import { createImagesOffice } from "./images";
import { createPackageOffice } from "./package";
import { createRenderOffice } from "./render";
import { research } from "./research";
import { createReviewOffice } from "./review";
import { script } from "./script";
import { createVoiceOffice } from "./voice";

const long = (over: Parameters<typeof video>[0] = {}) => video({ length: "long", ...over });
const part = () => structuredClone(dossierFixture) as Dossier;

const outline = (): Outline => ({
  title: "El robo de la Mona Lisa",
  summary: "En 1911 robaron la Mona Lisa del Louvre. Apareció en Florencia dos años después.",
  question: "¿Cómo se robaron el cuadro más famoso del mundo?",
  takeaway: "Lo robó alguien de adentro, y el robo la hizo famosa.",
  chapters: [
    { title: "La pared vacía", question: "¿Cómo salió del museo?", focus: "El robo." },
    { title: "Los sospechosos", question: "¿A quién culparon?", focus: "Picasso." },
    { title: "La vuelta", question: "¿Cómo apareció?", focus: "Florencia." },
  ],
});

const longDossier = () => mergeDossiers("La Mona Lisa", outline(), [part(), part(), part()]);

/** A chapter of 17 scenes made from the Mona Lisa script (see packages/video/test/long.test.ts). */
const chapter = (): ChapterDraft => {
  const s = structuredClone(scriptFixture) as Script;
  const scenes = [...s.scenes.slice(0, 16), ...s.scenes.slice(-1)].map((scene) => {
    const {
      image: _,
      from: __,
      to: ___,
      exact: ____,
      caption: _____,
      whole: ______,
      beat: _______,
      ...rest
    } = scene;
    return { ...rest, shot: { what: "El Louvre", queries: ["Louvre 1911"] } };
  });
  return { scenes, facts: s.facts };
};

const withOpinion = () => {
  const c = chapter();
  const scene = c.scenes[5];
  if (!scene) throw new Error("sin escena");
  scene.beat = "aporte";
  scene.narration = "Para mí, lo más raro es que nadie lo notara durante un día entero.";
  scene.highlight = [];
  scene.graphics = [];
  return c;
};

describe("research office, long video", () => {
  it("makes the index, researches each chapter and joins the dossiers", async () => {
    const { ctx, asked, files } = makeCtx({
      video: long(),
      answers: [answer(outline()), answer(part()), answer(part()), answer(part())],
    });
    const r = await research(ctx);
    expect(r).toMatchObject({ kind: "done", documents: [{ kind: "dossier" }] });
    const dossier = (r as unknown as { documents: { data: Dossier }[] }).documents[0]?.data;
    expect(dossier?.facts).toHaveLength(90);
    expect(dossier?.chapters?.map((c) => c.facts[0])).toEqual(["F1", "F31", "F61"]);
    expect(dossier?.outline?.question).toBe(outline().question);

    expect(asked[0]?.files["CLAUDE.md"]).toContain("Índice de un documental largo");
    expect(asked[0]?.tools).toEqual(["WebSearch", "WebFetch"]);
    const second = JSON.parse(asked[2]?.files["task.json"] ?? "{}");
    expect(second.capitulo.question).toBe("¿A quién culparon?");
    // what the first chapter found, so the second does not repeat it
    expect(second.yaJuntado).toHaveLength(30);
    expect([...files.keys()].sort()).toEqual([
      "long/outline.json",
      "long/research-1.json",
      "long/research-2.json",
      "long/research-3.json",
    ]);
  });

  it("asks again for an index whose chapters are not questions", async () => {
    const bad = outline();
    bad.chapters[0] = { ...bad.chapters[0]!, question: "El robo" };
    const { ctx, asked, rejected } = makeCtx({
      video: long(),
      answers: [
        answer(bad),
        answer(outline(), "run-2"),
        answer(part()),
        answer(part()),
        answer(part()),
      ],
    });
    expect(await research(ctx)).toMatchObject({ kind: "done" });
    expect(rejected[0]?.problems.join()).toContain("chapters.0.question");
    // fixing the index does not need to search again
    expect(asked[1]?.tools).toEqual([]);
  });

  it("after Claude's limit, goes on from the last chapter it kept", async () => {
    const first = makeCtx({
      video: long(),
      answers: [
        answer(outline()),
        answer(part()),
        failure({ kind: "rate_limited", message: "límite", retryAfterMs: null }),
      ],
    });
    expect(await research(first.ctx)).toEqual({ kind: "rate_limited", retryAfterMs: null });

    const again = makeCtx({
      video: long(),
      files: Object.fromEntries(first.files),
      answers: [answer(part()), answer(part())],
    });
    expect(await research(again.ctx)).toMatchObject({ kind: "done" });
    // only chapters 2 and 3: the index and chapter 1 were kept
    expect(again.asked).toHaveLength(2);
    expect(JSON.parse(again.asked[0]?.files["task.json"] ?? "{}").capitulo.title).toBe(
      "Los sospechosos",
    );
  });

  it("a short video is researched as always: one run, no index", async () => {
    const { ctx, asked, files } = makeCtx({ answers: [answer(part())] });
    expect(await research(ctx)).toMatchObject({ kind: "done", documents: [{ kind: "dossier" }] });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.maxTurns).toBe(40);
    expect(files.size).toBe(0);
  });
});

describe("script office, long video", () => {
  it("writes each chapter with its facts and the chapters before it, and joins them", async () => {
    const { ctx, asked } = makeCtx({
      video: long(),
      docs: { dossier: longDossier() },
      answers: [answer(chapter()), answer(chapter()), answer(chapter())],
    });
    const r = await script(ctx);
    expect(r).toMatchObject({ kind: "done", title: "El robo de la Mona Lisa" });
    const draft = draftDocSchema.parse(
      (r as unknown as { documents: { data: unknown }[] }).documents[0]?.data,
    );
    expect(draft.chapters?.map((c) => [c.title, c.start])).toEqual([
      ["La pared vacía", 0],
      ["Los sospechosos", 17],
      ["La vuelta", 34],
    ]);
    expect(draft.question).toBe(outline().question);

    expect(asked[0]?.files["CLAUDE.md"]).toContain("Guionista de documentales largos");
    expect(asked[0]?.files["anteriores.json"]).toBeUndefined();
    expect(JSON.parse(asked[2]?.files["anteriores.json"] ?? "[]")).toHaveLength(2);
    // each chapter gets only its facts
    const facts = JSON.parse(asked[1]?.files["dossier.json"] ?? "{}").facts as { id: string }[];
    expect(facts[0]?.id).toBe("F31");
    expect(facts).toHaveLength(30);
    expect(JSON.parse(asked[1]?.files["indice.json"] ?? "{}").capitulos[1].esElTuyo).toBe(true);
    expect(asked[0]?.prompt).toContain("1500 a 2100 caracteres");
    expect(asked[0]?.prompt).toContain("no le hagas preguntas");
    expect(asked[2]?.prompt).toContain("último capítulo");
  });

  it("puts the operator's opinion in the last two chapters", async () => {
    const { ctx, asked } = makeCtx({
      video: long({ contribution: "Me parece que el museo se lo buscó." }),
      docs: { dossier: longDossier() },
      answers: [answer(chapter()), answer(withOpinion()), answer(withOpinion())],
    });
    expect(await script(ctx)).toMatchObject({ kind: "done" });
    expect(asked[0]?.prompt).toContain("no lleva aporte");
    expect(asked[1]?.prompt).toContain("el museo se lo buscó");
  });

  it("asks to fix only the chapter that failed, with its errors", async () => {
    const bad = chapter();
    bad.scenes[3]!.narration += " Eran 7777 personas.";
    const { ctx, asked, rejected } = makeCtx({
      video: long(),
      docs: { dossier: longDossier() },
      answers: [
        answer(chapter()),
        answer(bad, "run-2"),
        answer(chapter(), "run-3"),
        answer(chapter()),
      ],
    });
    expect(await script(ctx)).toMatchObject({ kind: "done" });
    expect(rejected).toEqual([{ runId: "run-2", problems: expect.any(Array) }]);
    expect(asked[2]?.prompt).toContain("7777");
    expect(asked[2]?.files["anterior.json"]).toContain("7777");
  });

  it("a chapter that does not change is not asked for again", async () => {
    const first = makeCtx({
      video: long(),
      docs: { dossier: longDossier() },
      answers: [
        answer(chapter()),
        failure({ kind: "rate_limited", message: "límite", retryAfterMs: 1000 }),
      ],
    });
    expect(await script(first.ctx)).toEqual({ kind: "rate_limited", retryAfterMs: 1000 });
    const again = makeCtx({
      video: long(),
      docs: { dossier: longDossier() },
      files: Object.fromEntries(first.files),
      answers: [answer(chapter()), answer(chapter())],
    });
    expect(await script(again.ctx)).toMatchObject({ kind: "done" });
    expect(again.asked).toHaveLength(2);
  });

  it("needs a dossier with its index", async () => {
    const { ctx } = makeCtx({ video: long(), docs: { dossier: part() } });
    await expect(script(ctx)).rejects.toBeInstanceOf(OfficeFailure);
  });
});

describe("images office, long video", () => {
  /** Each search finds 3 pictures of its own: every scene asks for something different. */
  const downloads: string[] = [];
  const deps = {
    commons: {
      searchFiles: async (q: string) =>
        [0, 1, 2].map((k) => ({
          title: `${q} ${k}`,
          description: "d",
          date: "1911",
          author: "a",
          license: "Public domain",
          page: `https://commons/${q}/${k}`,
          width: 1500,
          height: 1000,
          score: 10 - k,
          thumb: `https://upload/${q}/${k}.jpg`,
        })),
      searchCategoryFiles: async () => [],
      articleFiles: async () => [],
      download: async (url: string) => {
        downloads.push(url);
        return new Uint8Array([9, 9]) as unknown as Buffer;
      },
    },
    shrink: async () => new Uint8Array([1]),
    sizeOf: () => ({ width: 1280, height: 853 }),
  };
  const draft = () =>
    joinChapters(
      { title: "El robo", question: "¿Cómo?", takeaway: "Así." },
      outline().chapters.map((c, n) => {
        const d = chapter();
        d.scenes.forEach((s, i) => {
          s.shot = { what: "algo", queries: [`c${n + 1}s${i + 1}`] };
        });
        return { title: c.title, question: c.question, draft: d };
      }),
    );
  const keep = answer({ keep: Array.from({ length: 30 }, (_, i) => i) });
  /** Puts candidates `first`, `first + 1`… on the 17 scenes of a chapter. */
  const assignment = (first: number) =>
    answer({
      scenes: Array.from({ length: 17 }, (_, i) => ({
        scene: i + 1,
        image: `i${String(first + i).padStart(2, "0")}`,
        from: { cx: 0.5, cy: 0.5, vw: 1 },
        to: { cx: 0.5, cy: 0.45, vw: 0.6 },
        exact: true,
      })),
    });
  const docs = () => ({ dossier: longDossier(), draft: draft() });

  it("finds and places the pictures chapter by chapter, never repeating one", async () => {
    downloads.length = 0;
    const { ctx, asked } = makeCtx({
      video: long(),
      docs: docs(),
      answers: [keep, assignment(1), keep, assignment(31), keep, assignment(61)],
    });
    const r = await createImagesOffice(deps)(ctx);
    if (r.kind !== "done") throw new Error("debía terminar");
    const sheet = r.documents[0]?.data as { candidates: { id: string }[] };
    const script = r.documents[1]?.data as Script;
    expect(sheet.candidates).toHaveLength(90);
    expect(script.scenes).toHaveLength(51);
    expect(script.chapters).toHaveLength(3);
    expect(new Set(script.scenes.map((s) => s.image)).size).toBe(51);
    expect(downloads).toHaveLength(90);
    // the second chapter sees its pictures and the ones the first did not use, not the used ones
    const offered = JSON.parse(asked[3]?.files["candidatas.json"] ?? "[]") as { id: string }[];
    const ids = offered.map((c) => c.id);
    expect(ids).toContain("i31");
    expect(ids).toContain("i18");
    expect(ids).not.toContain("i01");
    // the curator of a chapter sees only its scenes
    expect(JSON.parse(asked[2]?.files["escenas.json"] ?? "[]")).toHaveLength(17);
  });

  it("does not let a chapter use a picture of an earlier one", async () => {
    const { ctx, rejected } = makeCtx({
      video: long(),
      docs: docs(),
      answers: [keep, assignment(1), keep, assignment(1), assignment(31), keep, assignment(61)],
    });
    expect(await createImagesOffice(deps)(ctx)).toMatchObject({ kind: "done" });
    expect(rejected[0]?.problems.join()).toContain('"i01" no es una imagen candidata');
  });

  it("after Claude's limit, does not search or download the chapters it kept", async () => {
    const first = makeCtx({
      video: long(),
      docs: docs(),
      answers: [
        keep,
        assignment(1),
        failure({ kind: "rate_limited", message: "límite", retryAfterMs: null }),
      ],
    });
    expect(await createImagesOffice(deps)(first.ctx)).toMatchObject({ kind: "rate_limited" });
    downloads.length = 0;
    const again = makeCtx({
      video: long(),
      docs: docs(),
      files: Object.fromEntries(first.files),
      answers: [keep, assignment(31), keep, assignment(61)],
    });
    const r = await createImagesOffice(deps)(again.ctx);
    expect(r).toMatchObject({ kind: "done" });
    expect(again.asked).toHaveLength(4);
    expect(downloads).toHaveLength(60);
  });
});

describe("review office, long video", () => {
  const jpg = new Uint8Array([1, 2, 3]);
  const candidates = () => structuredClone(candidatesFixture);
  /** Three chapters of the Mona Lisa's scenes, with their pictures. */
  const longScript = (): Script => {
    const s = structuredClone(scriptFixture) as Script;
    const scenes = [...s.scenes.slice(0, 16), ...s.scenes.slice(-1)].map(
      ({ beat: _, ...scene }) => scene,
    );
    return {
      title: s.title,
      question: "¿Cómo?",
      takeaway: "Así.",
      chapters: outline().chapters.map((c, i) => ({
        title: c.title,
        question: c.question,
        start: i * 17,
      })),
      scenes: [...scenes, ...structuredClone(scenes), ...structuredClone(scenes)],
      facts: s.facts,
    };
  };
  const docs = () => ({
    dossier: longDossier(),
    images: { candidates: candidates() },
    script: longScript(),
  });
  const smallFiles = () =>
    Object.fromEntries(candidates().map((c) => [`images/${c.id}.small.jpg`, jpg]));
  const drawing = (ctx: ReturnType<typeof makeCtx>["ctx"]) => ({
    renderStills: async (jobs: readonly { outFile: string }[]) => {
      for (const job of jobs)
        await ctx.files.write(job.outFile.replace(`${ctx.mediaDir}/`, ""), jpg);
    },
  });
  const none = answer({ fixes: [] });

  it("checks the facts and then the frames chapter by chapter, only in 16:9", async () => {
    const caption = answer({
      fixes: [
        { scene: 1, kind: "imagen", problem: "es otra sala", caption: "Otra sala del Louvre" },
      ],
    });
    const { ctx, asked } = makeCtx({
      video: long(),
      docs: docs(),
      files: smallFiles(),
      answers: [none, none, none, none, caption, none],
    });
    const r = await createReviewOffice({ renderer: drawing(ctx) })(ctx);
    if (r.kind !== "done") throw new Error("debía terminar");
    expect(asked).toHaveLength(6);
    // the first look of chapter 2 sees its scenes with the numbers of the whole video
    const view = JSON.parse(asked[1]?.files["guion.json"] ?? "{}") as {
      scenes: { scene: number }[];
    };
    expect(view.scenes[0]?.scene).toBe(18);
    expect(JSON.parse(asked[1]?.files["dossier.json"] ?? "{}").facts[0].id).toBe("F31");
    // the frames: one per scene of the chapter, only horizontal
    const frames = asked[3]?.images ?? [];
    expect(frames).toHaveLength(17);
    expect(frames.every((f) => f.id.endsWith("-16x9"))).toBe(true);
    expect(asked[3]?.prompt).toContain("solo en horizontal");
    // a frame fix of chapter 2, scene 1, is scene 18 of the video
    const script = r.documents.find((d) => d.kind === "script")?.data as Script;
    expect(script.scenes[17]?.caption).toBe("Otra sala del Louvre");
    expect(script.scenes[0]?.caption).not.toBe("Otra sala del Louvre");
  });

  it("after Claude's limit, does not ask again what it kept", async () => {
    const first = makeCtx({
      video: long(),
      docs: docs(),
      files: smallFiles(),
      answers: [
        none,
        none,
        none,
        none,
        failure({ kind: "rate_limited", message: "límite", retryAfterMs: null }),
      ],
    });
    expect(await createReviewOffice({ renderer: drawing(first.ctx) })(first.ctx)).toMatchObject({
      kind: "rate_limited",
    });
    const again = makeCtx({
      video: long(),
      docs: docs(),
      files: Object.fromEntries(first.files),
      answers: [none, none],
    });
    const r = await createReviewOffice({ renderer: drawing(again.ctx) })(again.ctx);
    expect(r).toMatchObject({ kind: "done" });
    expect(again.asked).toHaveLength(2);
  });
});

describe("voice office, long video", () => {
  const longScript = (): Script => {
    const s = structuredClone(scriptFixture) as Script;
    const scenes = [...s.scenes.slice(0, 16), ...s.scenes.slice(-1)].map(
      ({ beat: _, ...scene }) => scene,
    );
    return {
      title: s.title,
      chapters: outline().chapters.map((c, i) => ({
        title: c.title,
        question: c.question,
        start: i * 17,
      })),
      scenes: [...scenes, ...structuredClone(scenes), ...structuredClone(scenes)],
      facts: s.facts,
    };
  };
  /** Every word 0.3 s, 0.1 s between words and 0.4 s between scenes; the "MP3" says how long. */
  const words = (texts: readonly string[]) => {
    const out: TtsWord[] = [];
    let t = 0;
    for (const text of texts) {
      for (const w of text.split(/\s+/).filter(Boolean)) {
        out.push({ word: w, start: t, end: t + 0.3 });
        t += 0.4;
      }
      t += 0.4;
    }
    return { words: out, seconds: t };
  };
  const tts = (fail?: (call: number) => TtsResult | null) => {
    let calls = 0;
    return {
      id: "elevenlabs" as const,
      synthesize: vi.fn(async (request: TtsRequest): Promise<TtsResult> => {
        const failed = fail?.(++calls);
        if (failed) return failed;
        const take = words(request.texts);
        return {
          ok: true,
          audio: Buffer.from(String(take.seconds)),
          mime: "audio/mpeg",
          words: take.words,
          characters: request.texts.join(" ").length,
          model: "eleven_v3",
          durationMs: 100,
        };
      }),
    };
  };
  const decode = async (audio: Uint8Array) =>
    new Int16Array(Math.round(Number(Buffer.from(audio).toString()) * SAMPLE_RATE));
  const decodeFile = async () => new Int16Array(0);
  type Doc = {
    scenes: { index: number; audio: string }[];
    chapters: unknown[];
    characters: number;
  };

  it("makes one take per chapter, each in its folder", async () => {
    const provider = tts();
    const { ctx, files } = makeCtx({
      video: long({ stage: "voicing" }),
      docs: { script: longScript() },
    });
    const r = await createVoiceOffice({ tts: provider, decode, decodeFile })(ctx);
    if (r.kind !== "done") throw new Error("debía terminar");
    expect(provider.synthesize).toHaveBeenCalledTimes(3);
    expect(provider.synthesize.mock.calls[1]?.[0].texts).toHaveLength(17);
    const doc = r.documents[0]?.data as Doc;
    expect(doc.scenes).toHaveLength(51);
    expect(doc.scenes.map((s) => s.index)).toEqual([...Array(51).keys()]);
    expect(doc.scenes[17]?.audio).toBe("voice/c2/s00.wav");
    expect(doc.chapters).toHaveLength(3);
    expect(files.has("voice/c3/full.mp3")).toBe(true);
    expect(r.usage?.[0]?.quantity).toBe(doc.characters);
  });

  it("pays again only the chapter whose text changed", async () => {
    const a = makeCtx({ video: long({ stage: "voicing" }), docs: { script: longScript() } });
    const r1 = await createVoiceOffice({ tts: tts(), decode, decodeFile })(a.ctx);
    if (r1.kind !== "done") throw new Error("debía terminar");
    const changed = longScript();
    changed.scenes[20]!.narration = "Una narración nueva para esta escena del segundo capítulo.";
    const provider = tts();
    const b = makeCtx({
      video: long({ stage: "voicing" }),
      docs: { script: changed, voice: r1.documents[0]?.data },
      files: Object.fromEntries(a.files),
    });
    const r2 = await createVoiceOffice({ tts: provider, decode, decodeFile })(b.ctx);
    expect(provider.synthesize).toHaveBeenCalledOnce();
    expect(provider.synthesize.mock.calls[0]?.[0].texts[3]).toContain("Una narración nueva");
    expect(r2).toMatchObject({ kind: "done", usage: [{ kind: "tts" }] });
    expect(
      (r2 as unknown as { documents: { data: Doc }[] }).documents[0]?.data.scenes,
    ).toHaveLength(51);
  });

  it("out of credits in a chapter, does not pay again the ones before it", async () => {
    const a = makeCtx({ video: long({ stage: "voicing" }), docs: { script: longScript() } });
    const broke = tts((call) =>
      call === 2 ? { ok: false, error: { kind: "no_credits", message: "sin créditos" } } : null,
    );
    expect(await createVoiceOffice({ tts: broke, decode, decodeFile })(a.ctx)).toMatchObject({
      kind: "pause",
      reason: "budget",
    });
    const provider = tts();
    const b = makeCtx({
      video: long({ stage: "voicing" }),
      docs: { script: longScript() },
      files: Object.fromEntries(a.files),
    });
    expect(await createVoiceOffice({ tts: provider, decode, decodeFile })(b.ctx)).toMatchObject({
      kind: "done",
    });
    expect(provider.synthesize).toHaveBeenCalledTimes(2);
  });

  it("uses the operator's recordings only when there is one for every chapter", async () => {
    const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    const script = longScript();
    const recordings = (chapters: number[]) =>
      Object.fromEntries(
        chapters.flatMap((n) => {
          const file = `own/c${n}/take-1.m4a`;
          const texts = script.scenes.slice((n - 1) * 17, n * 17).map((s) => s.narration);
          return [
            [`own/c${n}/upload.json`, json({ file })],
            [`own/c${n}/recording.json`, json({ file, heard: words(texts).words })],
          ];
        }),
      );
    const fileDecode = async () => new Int16Array(SAMPLE_RATE * 120);
    const some = makeCtx({
      video: long({ stage: "voicing" }),
      docs: { script },
      files: recordings([1, 3]),
    });
    await expect(
      createVoiceOffice({ tts: tts(), decode, decodeFile: fileDecode })(some.ctx),
    ).rejects.toThrow(/Faltan tus grabaciones de los capítulos 2/);

    const provider = tts();
    const all = makeCtx({
      video: long({ stage: "voicing" }),
      docs: { script },
      files: recordings([1, 2, 3]),
    });
    const r = await createVoiceOffice({ tts: provider, decode, decodeFile: fileDecode })(all.ctx);
    expect(provider.synthesize).not.toHaveBeenCalled();
    expect(r).toMatchObject({
      kind: "done",
      documents: [{ data: { voiceId: "own", characters: 0 } }],
    });
    expect(all.files.has("voice/c2/full.wav")).toBe(true);
  });
});

describe("render and package offices, long video", () => {
  const longScript = (): Script => {
    const s = structuredClone(scriptFixture) as Script;
    const scenes = [...s.scenes.slice(0, 16), ...s.scenes.slice(-1)].map(
      ({ beat: _, ...scene }) => scene,
    );
    return {
      title: s.title,
      chapters: outline().chapters.map((c, i) => ({
        title: c.title,
        question: c.question,
        start: i * 17,
      })),
      scenes: [...scenes, ...structuredClone(scenes), ...structuredClone(scenes)],
      facts: s.facts,
    };
  };
  const voice = {
    fingerprint: "f",
    voiceId: "v",
    model: "m",
    speed: null,
    characters: 1,
    fps: 30,
    totalFrames: 51 * 90,
    full: "voice/c1/full.mp3",
    scenes: Array.from({ length: 51 }, (_, i) => ({
      index: i,
      frames: 90,
      text: "t",
      audio: `voice/c${Math.floor(i / 17) + 1}/s${i % 17}.wav`,
      words: `voice/c${Math.floor(i / 17) + 1}/s${i % 17}.words.json`,
    })),
  };
  const docs = () => ({
    script: longScript(),
    dossier: longDossier(),
    images: { candidates: structuredClone(candidatesFixture) },
    voice,
  });
  const wordFiles = () =>
    Object.fromEntries(
      voice.scenes.map((s) => [
        s.words,
        new TextEncoder().encode('[{"word":"hola","start":0,"end":0.3}]'),
      ]),
    );

  it("renders only 16:9, with each chapter's card on its first scene", async () => {
    const jobs: { props: { format: string; shots: { chapter?: unknown }[] } }[] = [];
    const frames = voice.totalFrames + Math.round((longScript().scenes.at(-1)?.tail ?? 0) * 30) * 3;
    const { ctx } = makeCtx({
      video: long({ stage: "rendering" }),
      docs: docs(),
      files: wordFiles(),
    });
    const r = await createRenderOffice({
      renderer: {
        renderStills: async () => {},
        renderAll: async (j) => {
          jobs.push(...(j as unknown as typeof jobs));
          return j.map(() => 1000);
        },
      },
      probe: async () => ({ seconds: frames / 30, width: 1920, height: 1080, bytes: 900_000_000 }),
    })(ctx);
    expect(jobs.map((j) => j.props.format)).toEqual(["16x9"]);
    const shots = jobs[0]?.props.shots ?? [];
    expect(shots[0]?.chapter).toEqual({ n: 1, title: "La pared vacía" });
    expect(shots[17]?.chapter).toEqual({ n: 2, title: "Los sospechosos" });
    expect(shots[1]?.chapter).toBeUndefined();
    expect(r).toMatchObject({ kind: "done" });
  });

  it("takes the chapters from the script, one description and one thumbnail", async () => {
    const { chapters: _, ...proposed } = structuredClone(publicationFixture);
    const stills: { props: { format: string } }[] = [];
    const small = Object.fromEntries(
      candidatesFixture.map((c) => [`images/${c.id}.small.jpg`, new Uint8Array([1])]),
    );
    const { ctx, asked, files } = makeCtx({
      video: long({ stage: "packaging" }),
      docs: docs(),
      files: small,
      answers: [answer(proposed)],
    });
    const out = await createPackageOffice({
      renderer: {
        renderStills: async (j) => {
          stills.push(...(j as unknown as typeof stills));
        },
      },
    })(ctx);
    if (out.kind !== "done") throw new Error("debía terminar");
    const doc = out.documents[0]?.data as {
      publication: { chapters: { scene: number; title: string }[] };
      descriptionShort?: string;
      descriptionNormal: string;
      thumbnails: Record<string, string>;
    };
    expect(doc.publication.chapters).toEqual([
      { scene: 1, title: "La pared vacía" },
      { scene: 18, title: "Los sospechosos" },
      { scene: 35, title: "La vuelta" },
    ]);
    expect(doc.descriptionNormal).toContain("Los sospechosos");
    expect(doc.descriptionShort).toBeUndefined();
    expect(files.has("package/descripcion-short.txt")).toBe(false);
    expect(Object.keys(doc.thumbnails)).toEqual(["16x9"]);
    expect(stills.map((j) => j.props.format)).toEqual(["16x9"]);
    expect(asked[0]?.prompt).toContain("video largo");
  });
});

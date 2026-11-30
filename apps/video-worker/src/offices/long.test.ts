// Videos largos (ADR 0034): Investigación con índice y un dossier por capítulo, Guion por capítulo,
// y lo hecho se guarda (un corte sigue desde ahí).
import {
  type ChapterDraft,
  type Dossier,
  draftDocSchema,
  mergeDossiers,
  type Outline,
  type Script,
} from "@radev/video";
import { describe, expect, it } from "vitest";
import dossierFixture from "../../../../packages/video/test/fixtures/mona-dossier.json";
import scriptFixture from "../../../../packages/video/test/fixtures/mona-script.json";
import { OfficeFailure } from "../office";
import { answer, failure, makeCtx, video } from "./harness";
import { research } from "./research";
import { script } from "./script";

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

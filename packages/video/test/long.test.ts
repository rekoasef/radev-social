// Videos largos (ADR 0034): el índice, los dossiers por capítulo y los controles del guion largo.
import { describe, expect, it } from "vitest";
import {
  type ChapterDraft,
  chapterCharacters,
  chapterDossier,
  checkChapter,
  checkDraft,
  checkOutline,
  checkScript,
  compactDossier,
  type Draft,
  dossierSchema,
  draftDocSchema,
  joinChapters,
  mergeDossiers,
  type Outline,
  type Research,
  researchSchema,
  scriptSchema,
} from "../src";
import { monaCandidates, monaDossier, monaScript } from "./fixtures";

const dossierText = compactDossier(monaDossier()).text;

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

/**
 * A chapter made from the Mona Lisa script: its first 16 scenes and the last one (17 scenes, about
 * 1.600 characters, inside 1.500–2.100 for a video of 3 chapters).
 */
const chapter = (): ChapterDraft => {
  const s = monaScript();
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

const longDraft = (): Draft =>
  joinChapters(
    { title: "El robo", question: "¿Cómo?", takeaway: "Así." },
    outline().chapters.map((c) => ({ title: c.title, question: c.question, draft: chapter() })),
  );

describe("chapterCharacters", () => {
  it("each chapter's share keeps the whole between 4.500 and 7.000", () => {
    expect(chapterCharacters(3)).toEqual({ min: 1500, max: 2100 });
    expect(chapterCharacters(4)).toEqual({ min: 1125, max: 1750 });
  });
});

describe("checkOutline", () => {
  it("accepts an index of questions", () => {
    expect(checkOutline(outline())).toEqual([]);
  });

  it("wants questions, and different ones", () => {
    const o = outline();
    o.question = "El robo de la Mona Lisa";
    o.chapters[1] = { ...o.chapters[1]!, question: "¿Cómo salió del museo?" };
    const errors = checkOutline(o).join("\n");
    expect(errors).toMatch(/^question › tiene que ser una pregunta/m);
    expect(errors).toMatch(/chapters\.1\.question › repite/);
  });
});

describe("mergeDossiers", () => {
  const part = (): Research => {
    const d = monaDossier();
    return { ...d, facts: d.facts.slice(0, 10) };
  };

  it("numbers facts and quotes in order and says which ones are of each chapter", () => {
    const merged = mergeDossiers("La Mona Lisa", outline(), [part(), part(), part()]);
    expect(dossierSchema.safeParse(merged).success).toBe(true);
    expect(merged.facts.map((f) => f.id).slice(8, 12)).toEqual(["F9", "F10", "F11", "F12"]);
    expect(merged.chapters?.[1]?.facts[0]).toBe("F11");
    expect(merged.chapters?.[2]?.quotes).toEqual(["C7", "C8", "C9"]);
    expect(merged.facts[10]?.claim).toBe(merged.facts[0]?.claim);
    // the same dispute and the same doubt are told once
    expect(merged.disputed).toHaveLength(monaDossier().disputed.length);
    expect(merged.unconfirmed).toHaveLength(monaDossier().unconfirmed.length);
    expect(merged.outline?.chapters).toHaveLength(3);
  });

  it("gives each chapter its own facts and quotes, and the doubts of the whole topic", () => {
    const merged = mergeDossiers("La Mona Lisa", outline(), [part(), part(), part()]);
    const second = chapterDossier(merged, 1);
    expect(second.facts.map((f) => f.id)).toEqual(merged.chapters?.[1]?.facts);
    expect(second.quotes.map((q) => q.id)).toEqual(["C4", "C5", "C6"]);
    expect(second.disputed).toEqual(merged.disputed);
    expect("chapters" in second).toBe(false);
  });

  it("one research run still fits the AI's schema of a short video", () => {
    expect(researchSchema.safeParse(monaDossier()).success).toBe(true);
    const big = mergeDossiers("La Mona Lisa", outline(), [monaDossier(), monaDossier()]);
    expect(researchSchema.safeParse(big).success).toBe(false);
    expect(dossierSchema.safeParse(big).success).toBe(true);
  });
});

describe("checkChapter", () => {
  const check = (c: ChapterDraft, over: Partial<Parameters<typeof checkChapter>[2]> = {}) =>
    checkChapter(c, dossierText, { index: 2, chapters: 3, contribution: false, ...over });

  it("the Mona Lisa as the last chapter of three passes", () => {
    expect(check(chapter())).toEqual([]);
  });

  it("measures the chapter against its share of the video", () => {
    // 1.600 characters are too many for a chapter of a video of 4 (1.125 to 1.750)? no; too few? no.
    expect(check(chapter(), { chapters: 4, index: 3 })).toEqual([]);
    const c = chapter();
    c.scenes = c.scenes.slice(0, 11).concat(c.scenes.slice(-1));
    expect(check(c).join("\n")).toMatch(
      /narración del capítulo suma \d+ caracteres; tienen que ser 1500 a 2100: faltan/,
    );
  });

  it("wants 10 scenes at least", () => {
    const c = chapter();
    c.scenes = c.scenes.slice(-9);
    expect(check(c).join("\n")).toMatch(/el capítulo tiene 9 escenas/);
  });

  it("only the last chapter ends with a question to the viewer", () => {
    const c = chapter();
    const last = c.scenes.at(-1)!;
    last.narration = "Y así terminó la historia del cuadro más famoso del mundo, en Florencia.";
    last.highlight = [];
    expect(check(c).join("\n")).toMatch(/último capítulo/);
    expect(check(c, { index: 0 })).toEqual([]);
  });

  it("the operator's opinion goes in one scene of each of the last two chapters", () => {
    const c = chapter();
    expect(check(c, { contribution: true }).join("\n")).toMatch(/lleva el aporte del operador/);
    const scene = c.scenes[5]!;
    scene.beat = "aporte";
    scene.narration = "Para mí, lo más raro es que nadie lo notara durante un día entero.";
    scene.highlight = [];
    scene.graphics = [];
    expect(check(c, { contribution: true })).toEqual([]);
    // the first chapter of three does not carry it
    expect(check(c, { contribution: true, index: 0 }).join("\n")).toMatch(/no lleva aporte/);
  });

  it("still checks the numbers of the dossier (rule 9)", () => {
    const c = chapter();
    c.scenes[3]!.narration = `${c.scenes[3]!.narration} Eran 7777 personas.`;
    expect(check(c).join("\n")).toMatch(/scenes\.3\.narration › el número 7777/);
  });
});

describe("a long script", () => {
  it("joins its chapters: one list of scenes and where each chapter starts", () => {
    const d = longDraft();
    expect(d.chapters?.map((c) => c.start)).toEqual([0, 17, 34]);
    expect(d.scenes).toHaveLength(51);
    expect(draftDocSchema.safeParse(d).success).toBe(true);
    expect(checkDraft(d, dossierText)).toEqual([]);
  });

  it("has no form and no roles but «aporte»", () => {
    const d = longDraft();
    d.form = "misterio";
    d.scenes[3]!.beat = "pista";
    const errors = checkDraft(d, dossierText).join("\n");
    expect(errors).toMatch(/un video largo no lleva forma/);
    expect(errors).toMatch(/scenes\.3\.beat › en un video largo el único papel es «aporte»/);
  });

  it("checks the size of each chapter", () => {
    const d = longDraft();
    d.chapters = [
      { ...d.chapters![0]!, start: 0 },
      { ...d.chapters![1]!, start: 9 },
      { ...d.chapters![2]!, start: 34 },
    ];
    const errors = checkDraft(d, dossierText).join("\n");
    expect(errors).toMatch(/chapters\.0 › tiene 9 escenas/);
    expect(errors).toMatch(/chapters\.1 › tiene 25 escenas/);
  });

  it("a short script stays between 10 and 26 scenes, now that the schema takes up to 72", () => {
    const s = monaScript();
    expect(scriptSchema.safeParse(s).success).toBe(true);
    s.scenes = [...s.scenes, ...s.scenes].slice(0, 30);
    expect(checkScript(s, monaCandidates(), dossierText).join("\n")).toMatch(
      /un video corto tiene de 10 a 26 escenas; hay 30/,
    );
  });
});

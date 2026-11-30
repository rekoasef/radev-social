// Oficina de Guion: el documento `script` (escenas con imagen, encuadre y gráficos) y sus
// controles. La IA lo escribe (Zod lo valida, `checkScript` controla el sentido); el código dibuja
// y acredita. Las vistas se piensan en vertical: el render adapta el encuadre al formato 16:9.
import { VIDEO_BEATS, VIDEO_FORMS } from "@radev/core";
import { z } from "zod";
import { checkForm, type FormRequest } from "./forms";
import type { ImageCandidate } from "./images";
import { chapterCarriesContribution, chapterCharacters, chapterRanges, LONG } from "./long";
import { narrationWords, normWord, numbersIn } from "./text";

const short = (n: number) => z.string().min(1).max(n);

export const cueSchema = z.union([
  z.number().min(0).max(30).describe("Segundos desde el inicio de la escena."),
  z
    .object({
      word: z
        .string()
        .min(1)
        .describe("UNA palabra de la narración de ESTA escena, como está escrita."),
      nth: z.number().int().min(1).optional(),
      edge: z.enum(["start", "end"]).optional(),
      offset: z.number().min(-2).max(3).optional(),
    })
    .strict(),
]);
export type Cue = z.infer<typeof cueSchema>;

const when = { at: cueSchema, until: cueSchema.optional() };
const pos = z
  .enum(["arriba", "centro", "abajo"])
  .describe(
    "arriba: bajo los subtítulos · centro · abajo: tercio inferior (lo habitual para nombres).",
  );

export const graphicSchema = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("fecha"), text: short(26), sub: short(34).optional(), pos, ...when })
    .strict(),
  z
    .object({
      kind: z.literal("cifra"),
      value: z.number().int().min(0).max(100_000_000),
      unit: short(14).optional(),
      label: short(34),
      pos,
      ...when,
    })
    .strict(),
  z.object({ kind: z.literal("nombre"), name: short(30), role: short(44), pos, ...when }).strict(),
  z
    .object({
      kind: z.literal("cronologia"),
      pos,
      items: z
        .array(z.object({ date: short(14), text: short(30), at: cueSchema }).strict())
        .min(2)
        .max(4),
      until: cueSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("cita"), text: short(110), by: short(36), pos, ...when }).strict(),
]);
export type Graphic = z.infer<typeof graphicSchema>;

export const viewSchema = z
  .object({
    cx: z
      .number()
      .min(0)
      .max(1)
      .describe("Centro horizontal del encuadre (0 = borde izquierdo de la imagen, 1 = derecho)."),
    cy: z.number().min(0).max(1).describe("Centro vertical (0 = arriba, 1 = abajo)."),
    vw: z
      .number()
      .min(0.2)
      .max(1)
      .describe("Ancho de imagen que se ve: 1 = todo el ancho, 0,3 = un detalle chico."),
  })
  .strict();
export type View = z.infer<typeof viewSchema>;

/** What a scene has to show, written before any image is searched (ADR 0032). */
export const shotSchema = z
  .object({
    what: short(120).describe("Qué se tiene que ver mientras se dice esta escena."),
    queries: z
      .array(z.string().min(3).max(60))
      .min(1)
      .max(3)
      .describe("Búsquedas para Wikimedia Commons, de 1 a 3 palabras cada una."),
  })
  .strict();
export type Shot = z.infer<typeof shotSchema>;

export const scriptSceneSchema = z
  .object({
    narration: z.string().min(10).max(260),
    image: z
      .string()
      .regex(/^i\d{2,3}$/)
      .describe("El id de una imagen candidata (i01, i02…)."),
    from: viewSchema.describe("Encuadre al empezar la escena."),
    to: viewSchema.describe("Encuadre al terminar: el zoom o paneo lento."),
    caption: short(70)
      .optional()
      .describe("Qué es la imagen, si no es obvio (p. ej. «Reconstrucción publicada en 1913»)."),
    // Optional so that scripts written before it still parse; the AI must fill it (`aiScriptSchema`).
    exact: z
      .boolean()
      .optional()
      .describe(
        "true SOLO si la imagen es la persona, el objeto, el documento o el lugar de esa época que se nombra. Si es otro avión, otro objeto, una foto actual, un dibujo o algo parecido: false, y `caption` dice qué es.",
      ),
    whole: z
      .boolean()
      .optional()
      .describe(
        "true: en el Short la foto va entera, sobre un fondo desenfocado, en vez de llenar la pantalla. Para una foto apaisada donde el recorte vertical dejaría afuera lo importante (un grupo de personas, un documento, un objeto ancho).",
      ),
    highlight: z
      .array(z.string().min(1))
      .max(4)
      .optional()
      .describe("Palabras de la narración que se resaltan en los subtítulos."),
    graphics: z.array(graphicSchema).max(2),
    tail: z.number().min(0).max(3).optional(),
    // Optional so that scripts written before the forms still parse (ADR 0030).
    beat: z.enum(VIDEO_BEATS).optional().describe("El papel de la escena en la forma de contar."),
    // Optional so that scripts written before ADR 0032 still parse.
    shot: shotSchema.optional(),
  })
  .strict();
export type ScriptScene = z.infer<typeof scriptSceneSchema>;

const factItems = z.array(z.object({ claim: short(200), source: short(200) }).strict());
const describeFacts =
  "Cada dato o cifra de la narración y el `id` del dossier de donde sale (F1, F2…).";
/** What the AI writes: one short video, or one chapter of a long one. */
const factsSchema = factItems.max(40).describe(describeFacts);
/** A stored script: a long one carries the facts of all its chapters (ADR 0034). */
const storedFactsSchema = factItems.max(40 * 4).describe(describeFacts);

/** A chapter of a long video (ADR 0034): it starts at scene `start` (0 = the first one). */
export const chapterSchema = z
  .object({ title: short(50), question: short(160), start: z.number().int().min(0) })
  .strict();
export type ScriptChapter = z.infer<typeof chapterSchema>;

/** Up to 4 chapters of 18 scenes: a short one has 10 to 26, checked by `checkScript`. */
const MAX_SCENES = LONG.chapters.max * LONG.chapterScenes.max;

export const scriptSchema = z
  .object({
    title: short(80),
    form: z.enum(VIDEO_FORMS).optional().describe("La forma de contar del video."),
    // Optional so that scripts written before ADR 0032 still parse.
    question: short(160).optional(),
    takeaway: short(220).optional(),
    /** Only a long video has chapters (ADR 0034). */
    chapters: z.array(chapterSchema).min(LONG.chapters.min).max(LONG.chapters.max).optional(),
    scenes: z.array(scriptSceneSchema).min(10).max(MAX_SCENES),
    facts: storedFactsSchema,
  })
  .strict();
export type Script = z.infer<typeof scriptSchema>;

const imageless = {
  image: true,
  from: true,
  to: true,
  exact: true,
  caption: true,
  whole: true,
} as const;

const draftSceneSchema = scriptSceneSchema.omit(imageless).extend({
  shot: shotSchema,
  beat: z.enum(VIDEO_BEATS).describe("El papel de la escena en la forma de contar."),
});

/** What the Script office asks the AI for: the script without images (document `draft`). */
export const draftSchema = z
  .object({
    title: short(80),
    form: z.enum(VIDEO_FORMS).describe("La forma de contar del video."),
    question: short(160).describe("La ÚNICA pregunta que este video contesta."),
    takeaway: short(220).describe("En una frase: qué sabe quien lo mira que antes no sabía."),
    scenes: z.array(draftSceneSchema).min(10).max(26),
    facts: factsSchema,
  })
  .strict();

/** The `draft` document as stored: a short one (what `draftSchema` asked) or a long one, in chapters. */
export const draftDocSchema = z
  .object({
    title: short(80),
    form: z.enum(VIDEO_FORMS).optional(),
    question: short(160),
    takeaway: short(220),
    chapters: z.array(chapterSchema).min(LONG.chapters.min).max(LONG.chapters.max).optional(),
    scenes: z
      .array(scriptSceneSchema.omit(imageless).extend({ shot: shotSchema }))
      .min(10)
      .max(MAX_SCENES),
    facts: storedFactsSchema,
  })
  .strict();
export type Draft = z.infer<typeof draftDocSchema>;

/** What the Script office asks the AI for, chapter by chapter, in a long video (ADR 0034). */
export const chapterDraftSchema = z
  .object({
    scenes: z
      .array(
        scriptSceneSchema.omit(imageless).extend({
          shot: shotSchema,
          beat: z
            .enum(["aporte"])
            .optional()
            .describe("Solo `aporte`, en la escena con la opinión del operador; si no, nada."),
        }),
      )
      .min(8)
      .max(LONG.chapterScenes.max),
    facts: factsSchema,
  })
  .strict();
export type ChapterDraft = z.infer<typeof chapterDraftSchema>;

export type CheckOptions = {
  /**
   * The operator picks on the desk: an image already in another scene is allowed (up to 3 times).
   * The AI may repeat one only when no candidate is left unused.
   */
  repeats?: "free";
  /** Only the Script office: which form the script has to use (ADR 0030). */
  form?: FormRequest;
  /**
   * Only the Script office: whether the operator wrote «tu aporte» (ADR 0031). true: the script
   * carries it; false: it carries none. Absent: whatever the script already has.
   */
  contribution?: boolean;
  /** The draft has no images yet: only what is said and drawn on screen is checked. */
  images?: "pending";
};

// «creo» with its accent rules out «creó»; «mí» rules out «mi hermano».
const FIRST_PERSON =
  /(?<!\p{L})(para mí|a mí|a mi juicio|mi opinión|yo|creo|pienso|sospecho|me parece|me llama|me cuesta|me quedo|me inclino|me impresiona)(?!\p{L})/iu;

type BeatScene = { beat?: string; narration: string };

/**
 * Where an «aporte» scene may go and how it is said: never the first or the last scene of `range`
 * (the video, or a chapter of a long one), always in first person.
 */
function contributionScenes(
  scenes: readonly BeatScene[],
  range: { from: number; to: number },
  where: string,
): string[] {
  const errors: string[] = [];
  for (let i = range.from; i < range.to; i++) {
    if (scenes[i]?.beat !== "aporte") continue;
    if (i === range.from || i === range.to - 1) {
      errors.push(
        `scenes.${i}.beat › el «aporte» nunca es la primera ni la última escena ${where}`,
      );
    }
    if (!FIRST_PERSON.test(scenes[i]?.narration ?? "")) {
      errors.push(
        `scenes.${i}.narration › la escena «aporte» es una opinión en primera persona: empezala con «para mí», «creo que» o «me parece que»`,
      );
    }
  }
  return errors;
}

const opinionsIn = (scenes: readonly BeatScene[], from = 0, to = scenes.length) =>
  scenes.slice(from, to).filter((s) => s.beat === "aporte").length;

/** The scenes with the operator's opinion: 1 or 2, in the middle, in first person. */
function checkContribution(g: Script, expected: boolean | undefined): string[] {
  const errors: string[] = [];
  const opinions = opinionsIn(g.scenes);
  if (expected === true && (opinions < 1 || opinions > 2)) {
    errors.push(
      `scenes › el aporte del operador va en 1 o 2 escenas con \`beat\` «aporte»; hay ${opinions}`,
    );
  }
  if (expected === false && opinions > 0) {
    errors.push("scenes › este video no tiene aporte del operador: sacá las escenas «aporte»");
  }
  return [
    ...errors,
    ...contributionScenes(g.scenes, { from: 0, to: g.scenes.length }, "del video"),
  ];
}

/** The framing of a scene against the one before, and the caption of a stand-in image. */
function checkView(scenes: ScriptScene[], i: number): string[] {
  const errors: string[] = [];
  const s = scenes[i];
  if (!s) return errors;
  const at = `scenes.${i}`;
  const prev = scenes[i - 1];
  if (prev && prev.image === s.image) {
    const far =
      Math.abs(prev.to.cx - s.from.cx) + Math.abs(prev.to.cy - s.from.cy) > 0.3 ||
      Math.abs(prev.to.vw - s.from.vw) > 0.3;
    if (!far)
      errors.push(
        `${at}.from › misma imagen que la escena anterior con el mismo encuadre: cambiá de imagen o de zona`,
      );
  }
  if (
    Math.abs(s.from.cx - s.to.cx) + Math.abs(s.from.cy - s.to.cy) + Math.abs(s.from.vw - s.to.vw) <
    0.08
  ) {
    errors.push(`${at} › from y to casi iguales: tiene que haber un zoom o paneo`);
  }
  if (s.exact === false && !s.caption) {
    errors.push(
      `${at}.caption › la imagen no es exactamente lo que se nombra: el pie tiene que decir qué es`,
    );
  }
  return errors;
}

const NO_VIEW = { cx: 0.5, cy: 0.5, vw: 1 };

/** The checks of a draft: everything that does not depend on the images. */
export function checkDraft(
  draft: Draft,
  dossierText: string,
  options: Omit<CheckOptions, "images"> = {},
): string[] {
  const scenes = draft.scenes.map((s) => ({ ...s, image: "i00", from: NO_VIEW, to: NO_VIEW }));
  return checkScript({ ...draft, scenes }, [], dossierText, { ...options, images: "pending" });
}

/** What to do about a narration that is too long or too short, said so the AI can act on it. */
function lengthFix(
  scenes: readonly { narration: string }[],
  total: number,
  range: { min: number; max: number },
  offset = 0,
): string {
  const longest = scenes
    .map((s, i) => ({ n: offset + i + 1, length: s.narration.length }))
    .sort((a, b) => b.length - a.length)
    .slice(0, 4)
    .map((s) => `${s.n} (${s.length})`);
  return total > range.max
    ? `sobran ${total - (range.max - 150)} para llegar a ${thousands(range.max - 150)}: acortá las más largas (escenas ${longest.join(", ")}) a menos de 100 cada una, o sacá una escena`
    : `faltan ${range.min + 100 - total} para llegar a ${thousands(range.min + 100)}: sumá una o dos escenas con hechos del dossier`;
}

/** 1800 → «1.800» (in Spanish, `toLocaleString` leaves four digits without a dot). */
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

const narrationLength = (scenes: readonly { narration: string }[]) =>
  scenes.reduce((n, s) => n + s.narration.length, 0);

/** Size of a short video: 10 to 26 scenes, 1.300 to 1.950 characters. */
function checkShortLength(g: Script): string[] {
  const errors: string[] = [];
  if (g.scenes.length > 26) {
    errors.push(`scenes › un video corto tiene de 10 a 26 escenas; hay ${g.scenes.length}`);
  }
  const total = narrationLength(g.scenes);
  if (total < 1300 || total > 1950) {
    // Say exactly what to do: a vague "too long" took the first real video three tries.
    errors.push(
      `scenes › la narración suma ${total} caracteres; tienen que ser 1.300 a 1.950 (~100 a 140 s): ${lengthFix(g.scenes, total, { min: 1300, max: 1950 })}`,
    );
  }
  return errors;
}

/** Size and shape of a long video (ADR 0034): its chapters, no form, the operator's opinion. */
function checkLong(g: Script, contribution: boolean | undefined): string[] {
  const chapters = g.chapters ?? [];
  const errors: string[] = [];
  if (g.form)
    errors.push("form › un video largo no lleva forma de contar: lo ordenan sus capítulos");
  g.scenes.forEach((s, i) => {
    if (s.beat && s.beat !== "aporte") {
      errors.push(`scenes.${i}.beat › en un video largo el único papel es «aporte»`);
    }
  });
  if (chapters[0]?.start !== 0)
    errors.push("chapters.0.start › el primer capítulo empieza en la escena 0");
  const ranges = chapterRanges(chapters, g.scenes.length);
  const size = chapterCharacters(chapters.length);
  ranges.forEach(({ from, to }, c) => {
    const n = to - from;
    if (n < LONG.chapterScenes.min || n > LONG.chapterScenes.max) {
      errors.push(
        `chapters.${c} › tiene ${n} escenas; cada capítulo tiene de ${LONG.chapterScenes.min} a ${LONG.chapterScenes.max}`,
      );
    }
    if (n <= 0) return;
    const scenes = g.scenes.slice(from, to);
    const total = narrationLength(scenes);
    if (total < size.min || total > size.max) {
      errors.push(
        `chapters.${c} › la narración del capítulo suma ${total} caracteres; tienen que ser ${size.min} a ${size.max}: ${lengthFix(scenes, total, size, from)}`,
      );
    }
    const opinions = opinionsIn(g.scenes, from, to);
    const carries = chapterCarriesContribution(c, chapters.length);
    if (contribution === true && opinions !== (carries ? 1 : 0)) {
      errors.push(
        carries
          ? `chapters.${c} › el aporte del operador va en UNA escena «aporte» de este capítulo; hay ${opinions}`
          : `chapters.${c} › el aporte del operador va en los dos últimos capítulos: sacá la escena «aporte» de este`,
      );
    }
    if (contribution !== true && opinions > (contribution === false ? 0 : 1)) {
      errors.push(
        contribution === false
          ? `chapters.${c} › este video no tiene aporte del operador: sacá las escenas «aporte»`
          : `chapters.${c} › como mucho una escena «aporte» por capítulo; hay ${opinions}`,
      );
    }
    errors.push(...contributionScenes(g.scenes, { from, to }, "del capítulo"));
  });
  const total = narrationLength(g.scenes);
  if (total < LONG.characters.min || total > LONG.characters.max) {
    errors.push(
      `scenes › la narración suma ${total} caracteres; un video largo tiene de ${LONG.characters.min} a ${LONG.characters.max}`,
    );
  }
  return errors;
}

/**
 * The checks of each scene that do not depend on its image: the cue words, the dates and figures on
 * screen, the highlighted words and the numbers of the dossier (rule 9).
 */
function checkScenes(
  scenes: readonly Omit<ScriptScene, "image" | "from" | "to">[],
  dossierNums: Set<string>,
): string[] {
  const errors: string[] = [];
  scenes.forEach((s, i) => {
    const at = `scenes.${i}`;
    const words = narrationWords(s.narration);
    const cue = (c: Cue | undefined, path: string) => {
      if (c === undefined || typeof c === "number") return;
      const target = normWord(c.word);
      const count = words.filter((w) => w === target).length;
      if (!target || c.word.includes(" "))
        errors.push(`${at}.${path} › "${c.word}" tiene que ser UNA palabra`);
      else if (count < (c.nth ?? 1))
        errors.push(`${at}.${path} › la palabra "${c.word}" no está en la narración de la escena`);
    };
    s.graphics.forEach((gr, j) => {
      // una fecha en pantalla tiene que ser la que dice la voz (si no, es un dato sin respaldo)
      if (gr.kind === "fecha") {
        const said = new Set(numbersIn(`${s.narration} ${s.caption ?? ""}`));
        for (const n of numbersIn(`${gr.text} ${gr.sub ?? ""}`)) {
          if (!said.has(n))
            errors.push(
              `${at}.graphics.${j} › la fecha en pantalla incluye ${n}, que la narración de la escena no dice: sacá ese número del cartel o decilo en la narración`,
            );
        }
      }
      if (gr.kind === "cronologia") {
        gr.items.forEach((it, k) => {
          cue(it.at, `graphics.${j}.items.${k}.at`);
        });
      } else cue(gr.at, `graphics.${j}.at`);
      cue("until" in gr ? gr.until : undefined, `graphics.${j}.until`);
      if (gr.kind === "cifra" && gr.unit && normWord(gr.label).includes(normWord(gr.unit))) {
        errors.push(
          `${at}.graphics.${j}.label › repite la unidad "${gr.unit}": la etiqueta tiene que completar la frase, no repetirla`,
        );
      }
      if (gr.kind === "cifra" && !dossierNums.has(String(gr.value))) {
        errors.push(
          `${at}.graphics.${j}.value › ${gr.value} no está en el dossier (regla 9: no inventar números)`,
        );
      }
    });
    for (const h of s.highlight ?? []) {
      if (!words.includes(normWord(h)))
        errors.push(`${at}.highlight › "${h}" no está en la narración`);
    }
    for (const n of numbersIn(s.narration)) {
      if (!dossierNums.has(n))
        errors.push(`${at}.narration › el número ${n} no está en el dossier (regla 9)`);
    }
  });
  return errors;
}

/** Distinct images a chapter of a long video shows at least. */
export const CHAPTER_IMAGES = 5;

/**
 * The images of some scenes (a video, or one chapter of a long one): candidates that exist, a framing
 * that moves, no picture repeated while others are left, and enough different ones.
 */
export function checkImages(
  scenes: ScriptScene[],
  candidates: readonly ImageCandidate[],
  options: { repeats?: "free"; distinct?: number } = {},
): string[] {
  const errors: string[] = [];
  const ids = new Set(candidates.map((c) => c.id));
  const used = new Map<string, number>();
  scenes.forEach((s, i) => {
    if (!ids.has(s.image))
      errors.push(`scenes.${i}.image › "${s.image}" no es una imagen candidata`);
    used.set(s.image, (used.get(s.image) ?? 0) + 1);
    errors.push(...checkView(scenes, i));
  });
  for (const [id, n] of used)
    if (n > 3) errors.push(`scenes › la imagen ${id} se usa ${n} veces (máximo 3)`);
  // Anticitera: told «no repitas imágenes», the rewrite still repeated three with candidates to spare.
  const unused = candidates.filter((c) => !used.has(c.id)).map((c) => c.id);
  if (options.repeats !== "free" && unused.length > 0) {
    for (const [id, n] of used) {
      if (n < 2 || !ids.has(id)) continue;
      const at = scenes.flatMap((s, i) => (s.image === id ? [i + 1] : []));
      errors.push(
        `scenes › la imagen ${id} se repite en las escenas ${at.join(", ")} y quedan ${unused.length} candidatas sin usar (${unused.slice(0, 8).join(", ")}${unused.length > 8 ? "…" : ""}): cada imagen va en una sola escena mientras alcancen`,
      );
    }
  }
  const distinct = options.distinct ?? 6;
  if (used.size < distinct)
    errors.push(
      `scenes › solo ${used.size} imágenes distintas; usá al menos ${distinct} para que no se haga monótono`,
    );
  return errors;
}

/** Errores de sentido del guion (vacío = bien). Un guion con `chapters` es un video largo. */
export function checkScript(
  g: Script,
  candidates: ImageCandidate[],
  dossierText: string,
  options: CheckOptions = {},
): string[] {
  const long = g.chapters !== undefined;
  const errors: string[] = long
    ? checkLong(g, options.contribution)
    : [
        ...checkForm(g, options.form),
        ...checkContribution(g, options.contribution),
        ...checkShortLength(g),
      ];
  const withImages = options.images !== "pending";
  if (withImages) {
    const distinct = long ? CHAPTER_IMAGES * (g.chapters?.length ?? 0) : 6;
    errors.push(...checkImages(g.scenes, candidates, { repeats: options.repeats, distinct }));
  }
  errors.push(...checkScenes(g.scenes, new Set(numbersIn(dossierText))));
  const last = g.scenes.at(-1);
  if (last && !last.narration.trim().endsWith("?"))
    errors.push("scenes.last › la última escena tiene que terminar con una pregunta al espectador");
  const gcount = g.scenes.reduce((n, s) => n + s.graphics.length, 0);
  const graphics = long ? CHAPTER_GRAPHICS * (g.chapters?.length ?? 0) : 5;
  if (gcount < graphics)
    errors.push(
      `graphics › hay ${gcount}; poné al menos ${graphics} gráficos en el video (fechas, cifras, nombres, cronología)`,
    );
  return errors;
}

/** Graphics a chapter of a long video carries at least. */
const CHAPTER_GRAPHICS = 3;

export type ChapterCheck = {
  /** 0 = the first chapter. */
  index: number;
  chapters: number;
  /** Whether the video carries the operator's opinion (ADR 0031). */
  contribution: boolean;
};

/**
 * The checks of one chapter of a long video, as the AI wrote it (ADR 0034): what does not depend on
 * the images or on the other chapters. The scene numbers are the chapter's (0 = its first scene).
 */
export function checkChapter(c: ChapterDraft, dossierText: string, o: ChapterCheck): string[] {
  const errors: string[] = [];
  const n = c.scenes.length;
  if (n < LONG.chapterScenes.min) {
    errors.push(
      `scenes › el capítulo tiene ${n} escenas; tienen que ser de ${LONG.chapterScenes.min} a ${LONG.chapterScenes.max}`,
    );
  }
  const size = chapterCharacters(o.chapters);
  const total = narrationLength(c.scenes);
  if (total < size.min || total > size.max) {
    errors.push(
      `scenes › la narración del capítulo suma ${total} caracteres; tienen que ser ${size.min} a ${size.max}: ${lengthFix(c.scenes, total, size)}`,
    );
  }
  errors.push(...checkScenes(c.scenes, new Set(numbersIn(dossierText))));
  const expected = o.contribution && chapterCarriesContribution(o.index, o.chapters) ? 1 : 0;
  const opinions = opinionsIn(c.scenes);
  if (opinions !== expected) {
    errors.push(
      expected
        ? `scenes › este capítulo lleva el aporte del operador en UNA escena con \`beat\` «aporte»; hay ${opinions}`
        : "scenes › este capítulo no lleva aporte del operador: sacá las escenas «aporte»",
    );
  }
  errors.push(...contributionScenes(c.scenes, { from: 0, to: n }, "del capítulo"));
  const last = c.scenes.at(-1);
  if (o.index === o.chapters - 1 && last && !last.narration.trim().endsWith("?")) {
    errors.push(
      "scenes.last › es el último capítulo: la última escena cierra el video con una pregunta al espectador",
    );
  }
  const graphics = c.scenes.reduce((k, s) => k + s.graphics.length, 0);
  if (graphics < CHAPTER_GRAPHICS) {
    errors.push(
      `graphics › hay ${graphics}; poné al menos ${CHAPTER_GRAPHICS} gráficos en el capítulo (fechas, cifras, nombres, cronología)`,
    );
  }
  return errors;
}

/**
 * The draft of a long video, from its chapters as the AI wrote them: one list of scenes, the
 * chapters with the scene where each starts, and the facts of all of them.
 */
export function joinChapters(
  head: Pick<Draft, "title" | "question" | "takeaway">,
  chapters: readonly { title: string; question: string; draft: ChapterDraft }[],
): Draft {
  let start = 0;
  const out: ScriptChapter[] = [];
  for (const c of chapters) {
    out.push({ title: c.title, question: c.question, start });
    start += c.draft.scenes.length;
  }
  return {
    ...head,
    chapters: out,
    scenes: chapters.flatMap((c) => c.draft.scenes),
    facts: chapters.flatMap((c) => c.draft.facts),
  };
}

/**
 * Las palabras resaltadas que la narración ya no dice dejan de resaltarse (al cambiarla el operador
 * o la verificación). Modifica la escena que recibe.
 */
export function dropUnspokenHighlights(scene: { narration: string; highlight?: string[] }): void {
  const words = narrationWords(scene.narration);
  const kept = scene.highlight?.filter((h) => words.includes(normWord(h)));
  if (kept?.length) scene.highlight = kept;
  else delete scene.highlight;
}

/**
 * `highlight` son palabras sueltas: la IA a veces manda frases. Se parten en palabras (de más de 2
 * letras, sin repetir, máximo 4). No modifica el guion que recibe.
 */
export function normalizeHighlights<T extends { scenes: { highlight?: string[] }[] }>(
  script: T,
): T {
  return {
    ...script,
    scenes: script.scenes.map((s) =>
      s.highlight
        ? {
            ...s,
            highlight: [
              ...new Set(s.highlight.flatMap((h) => h.split(/\s+/)).filter((w) => w.length > 2)),
            ].slice(0, 4),
          }
        : s,
    ),
  };
}

/**
 * Arreglos que hace el código antes de controlar, para no gastar un intento de la IA en ellos: la
 * etiqueta de una cifra que repite la unidad («200.000 dólares · dólares exigidos») pierde la palabra
 * repetida. No modifica el guion que recibe.
 */
export function tidyScript<T extends { scenes: { highlight?: string[]; graphics: Graphic[] }[] }>(
  script: T,
): T {
  const normalized = normalizeHighlights(script);
  return {
    ...normalized,
    scenes: normalized.scenes.map((s) => ({
      ...s,
      graphics: s.graphics.map((g) => {
        if (g.kind !== "cifra" || !g.unit) return g;
        const unit = normWord(g.unit);
        const words = g.label.split(/\s+/);
        const kept = words.filter((w) => normWord(w) !== unit);
        return kept.length === words.length || kept.length === 0
          ? g
          : { ...g, label: kept.join(" ") };
      }),
    })),
  };
}

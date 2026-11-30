// Oficina de Guion: el documento `script` (escenas con imagen, encuadre y gráficos) y sus
// controles. La IA lo escribe (Zod lo valida, `checkScript` controla el sentido); el código dibuja
// y acredita. Las vistas se piensan en vertical: el render adapta el encuadre al formato 16:9.
import { VIDEO_BEATS, VIDEO_FORMS } from "@radev/core";
import { z } from "zod";
import { checkForm, type FormRequest } from "./forms";
import type { ImageCandidate } from "./images";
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

const factsSchema = z
  .array(z.object({ claim: short(200), source: short(200) }).strict())
  .max(40)
  .describe("Cada dato o cifra de la narración y el `id` del dossier de donde sale (F1, F2…).");

export const scriptSchema = z
  .object({
    title: short(80),
    form: z.enum(VIDEO_FORMS).optional().describe("La forma de contar del video."),
    // Optional so that scripts written before ADR 0032 still parse.
    question: short(160).optional(),
    takeaway: short(220).optional(),
    scenes: z.array(scriptSceneSchema).min(10).max(26),
    facts: factsSchema,
  })
  .strict();
export type Script = z.infer<typeof scriptSchema>;

const draftSceneSchema = scriptSceneSchema
  .omit({ image: true, from: true, to: true, exact: true, caption: true, whole: true })
  .extend({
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
export type Draft = z.infer<typeof draftSchema>;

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

/** The scenes with the operator's opinion: 1 or 2, in the middle, in first person. */
function checkContribution(g: Script, expected: boolean | undefined): string[] {
  const errors: string[] = [];
  const opinions = g.scenes.flatMap((s, i) => (s.beat === "aporte" ? [i] : []));
  if (expected === true && (opinions.length < 1 || opinions.length > 2)) {
    errors.push(
      `scenes › el aporte del operador va en 1 o 2 escenas con \`beat\` «aporte»; hay ${opinions.length}`,
    );
  }
  if (expected === false && opinions.length > 0) {
    errors.push("scenes › este video no tiene aporte del operador: sacá las escenas «aporte»");
  }
  for (const i of opinions) {
    if (i === 0 || i === g.scenes.length - 1) {
      errors.push(`scenes.${i}.beat › el «aporte» nunca es la primera ni la última escena`);
    }
    if (!FIRST_PERSON.test(g.scenes[i]?.narration ?? "")) {
      errors.push(
        `scenes.${i}.narration › la escena «aporte» es una opinión en primera persona: empezala con «para mí», «creo que» o «me parece que»`,
      );
    }
  }
  return errors;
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

/** Errores de sentido del guion (vacío = bien). */
export function checkScript(
  g: Script,
  candidates: ImageCandidate[],
  dossierText: string,
  options: CheckOptions = {},
): string[] {
  const errors: string[] = [
    ...checkForm(g, options.form),
    ...checkContribution(g, options.contribution),
  ];
  const withImages = options.images !== "pending";
  const ids = new Set(candidates.map((c) => c.id));
  const used = new Map<string, number>();
  const dossierNums = new Set(numbersIn(dossierText));
  const total = g.scenes.reduce((n, s) => n + s.narration.length, 0);
  if (total < 1300 || total > 1950) {
    // Say exactly what to do: a vague "too long" took the first real video three tries.
    const longest = g.scenes
      .map((s, i) => ({ n: i + 1, length: s.narration.length }))
      .sort((a, b) => b.length - a.length)
      .slice(0, 4)
      .map((s) => `${s.n} (${s.length})`);
    const fix =
      total > 1950
        ? `sobran ${total - 1800} para llegar a 1.800: acortá las más largas (escenas ${longest.join(", ")}) a menos de 100 cada una, o sacá una escena`
        : `faltan ${1400 - total} para llegar a 1.400: sumá una o dos escenas con hechos del dossier`;
    errors.push(
      `scenes › la narración suma ${total} caracteres; tienen que ser 1.300 a 1.950 (~100 a 140 s): ${fix}`,
    );
  }
  g.scenes.forEach((s, i) => {
    const at = `scenes.${i}`;
    if (withImages) {
      if (!ids.has(s.image)) errors.push(`${at}.image › "${s.image}" no es una imagen candidata`);
      used.set(s.image, (used.get(s.image) ?? 0) + 1);
      errors.push(...checkView(g.scenes, i));
    }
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
  for (const [id, n] of used)
    if (n > 3) errors.push(`scenes › la imagen ${id} se usa ${n} veces (máximo 3)`);
  // Anticitera: told «no repitas imágenes», the rewrite still repeated three with candidates to spare.
  const unused = candidates.filter((c) => !used.has(c.id)).map((c) => c.id);
  if (options.repeats !== "free" && unused.length > 0) {
    for (const [id, n] of used) {
      if (n < 2 || !ids.has(id)) continue;
      const scenes = g.scenes.flatMap((s, i) => (s.image === id ? [i + 1] : []));
      errors.push(
        `scenes › la imagen ${id} se repite en las escenas ${scenes.join(", ")} y quedan ${unused.length} candidatas sin usar (${unused.slice(0, 8).join(", ")}${unused.length > 8 ? "…" : ""}): cada imagen va en una sola escena mientras alcancen`,
      );
    }
  }
  if (withImages && used.size < 6)
    errors.push(
      `scenes › solo ${used.size} imágenes distintas; usá al menos 6 para que no se haga monótono`,
    );
  const last = g.scenes.at(-1);
  if (last && !last.narration.trim().endsWith("?"))
    errors.push("scenes.last › la última escena tiene que terminar con una pregunta al espectador");
  const gcount = g.scenes.reduce((n, s) => n + s.graphics.length, 0);
  if (gcount < 5)
    errors.push(
      `graphics › hay ${gcount}; poné al menos 5 gráficos en el video (fechas, cifras, nombres, cronología)`,
    );
  return errors;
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

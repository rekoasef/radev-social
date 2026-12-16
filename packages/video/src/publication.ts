// Oficina de Publicación: título, gancho, capítulos y miniatura (la IA lo propone, el código lo
// controla) y las dos descripciones listas para pegar en YouTube.
import { z } from "zod";
import { creditLine, type ImageCandidate } from "./images";
import { isRecreation, RECREATION_CREDIT } from "./recreation";
import type { Script } from "./script";
import { clock } from "./text";

const chapterSchema = z
  .object({ scene: z.number().int().min(1), title: z.string().min(3).max(40) })
  .strict();

/**
 * La miniatura: la IA elige la imagen, el encuadre y qué palabras del título se resaltan. El texto es
 * el título del video y lo pone el código (pedido del operador, 2026-12-16): antes la IA escribía
 * otro y casi nunca tenía que ver con el título.
 */
const thumbnailSchema = z
  .object({
    image: z.string().regex(/^i\d{2,3}$/),
    cx: z.number().min(0).max(1),
    cy: z.number().min(0).max(1),
    vw: z.number().min(0.25).max(1),
    accent: z.string().min(2).max(24),
  })
  .strict();

export const publicationSchema = z
  .object({
    title: z.string().min(10).max(70),
    hook: z.string().min(80).max(420),
    hashtags: z
      .array(z.string().regex(/^#[\p{L}\p{N}]{3,24}$/u))
      .min(3)
      .max(5),
    chapters: z.array(chapterSchema).min(4).max(8),
    thumbnail: thumbnailSchema,
  })
  .strict();
export type Publication = z.infer<typeof publicationSchema>;

/**
 * The publication as the package keeps it: a long video's chapters are the script's (3 or 4, ADR
 * 0034) and a video that is only a Short has none (ADR 0039).
 */
export const packagePublicationSchema = publicationSchema.extend({
  chapters: z.array(chapterSchema).max(8),
  // The packages from before 2026-12-16 keep the texts the AI wrote; they are no longer drawn.
  thumbnail: thumbnailSchema.extend({
    kicker: z.string().optional(),
    lines: z.array(z.string()).optional(),
  }),
});

/**
 * What the AI proposes for a long video (the chapters are the script's) and for one that is only a
 * Short (it has no chapters, ADR 0039): everything but the chapters.
 */
export const longPublicationSchema = publicationSchema.omit({ chapters: true });

/** The chapters of a long video's description: the script's own, where each one starts (ADR 0034). */
export function scriptChapters(script: Script): Publication["chapters"] {
  return (script.chapters ?? []).map((c) => ({ scene: c.start + 1, title: c.title.slice(0, 40) }));
}

export const FPS = 30;

/** Segundo en que empieza cada escena: voz (cuadros) más la cola de cada una. */
export function sceneStarts(frames: number[], tails: (number | undefined)[], fps = FPS): number[] {
  const starts: number[] = [];
  let acc = 0;
  frames.forEach((f, i) => {
    starts.push(acc);
    acc += (f + Math.round((tails[i] ?? 0) * fps)) / fps;
  });
  return starts;
}

/** Errores de sentido de la publicación (vacío = bien). `starts`: ver `sceneStarts`. */
export function checkPublication(m: Publication, script: Script, starts: number[]): string[] {
  const errs: string[] = [];
  const usedIds = new Set(script.scenes.map((s) => s.image));
  if (!usedIds.has(m.thumbnail.image))
    errs.push(`thumbnail.image › ${m.thumbnail.image} no se usa en el video`);
  // The thumbnail promises what the video is about: not an image that stands in for something else.
  const standIn = (id: string) =>
    script.scenes.filter((s) => s.image === id).every((s) => s.exact === false);
  if (usedIds.has(m.thumbnail.image) && standIn(m.thumbnail.image)) {
    const real = [...usedIds].filter((id) => !standIn(id));
    if (real.length > 0) {
      errs.push(
        `thumbnail.image › ${m.thumbnail.image} no es del hecho mismo; elegí una de: ${real.join(", ")}`,
      );
    }
  }
  // The thumbnail says the title (thumbTitleLayout): what it highlights has to be in it.
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const titleWords = new Set(m.title.split(/\s+/).map(norm));
  const accent = m.thumbnail.accent.split(/\s+/).filter(Boolean);
  if (accent.length > 2) errs.push(`thumbnail.accent › ${accent.length} palabras; máximo 2`);
  if (!accent.every((w) => titleWords.has(norm(w)))) {
    errs.push(
      `thumbnail.accent › "${m.thumbnail.accent}" tiene que estar escrito igual en el título`,
    );
  }
  // Without the 16:9 video there are no chapters (ADR 0039): the Short has none.
  const sc = m.chapters.map((c) => c.scene);
  if (sc.length > 0 && sc[0] !== 1)
    errs.push("chapters › el primero tiene que ser la escena 1 (0:00)");
  for (const [i, c] of sc.entries()) {
    if (c > script.scenes.length) errs.push(`chapters.${i} › escena ${c} inexistente`);
    const prev = sc[i - 1];
    if (prev !== undefined && (starts[c - 1] ?? 0) - (starts[prev - 1] ?? 0) < 10) {
      errs.push(`chapters.${i} › a menos de 10 s del anterior (YouTube lo exige)`);
    }
  }
  return errs;
}

export type DossierSource = { id: string; sourceTitle?: string; url?: string };

export type DescriptionInput = {
  publication: Publication;
  script: Script;
  candidates: ImageCandidate[];
  /** Los hechos del dossier (para las fuentes). */
  facts: DossierSource[];
  starts: number[];
  /** The operator read it himself: no notice about an AI voice (ADR 0033). */
  ownVoice?: boolean;
};

const RECREATIONS_NOTICE = `Algunas escenas usan recreaciones hechas con IA, no imágenes de archivo: en pantalla dicen «${RECREATION_CREDIT}».`;
const AI_NOTICE = "Narración con voz generada por IA. Relato basado en las fuentes citadas.";
const OWN_NOTICE = "Relato basado en las fuentes citadas.";
const notice = (input: DescriptionInput) => (input.ownVoice ? OWN_NOTICE : AI_NOTICE);

function sourceLines({ script, facts }: DescriptionInput) {
  const ids = new Set(script.facts.flatMap((f) => f.source.match(/F\d+/g) ?? []));
  const seen = new Set<string>();
  return facts
    .filter((f) => ids.has(f.id) && f.url && !seen.has(f.url) && seen.add(f.url))
    .map((f) => `- ${f.sourceTitle ?? f.url} — ${f.url}`);
}

/** Las imágenes distintas que usa el guion, en orden de aparición. */
export function usedImages(script: Script, candidates: ImageCandidate[]): ImageCandidate[] {
  return [...new Set(script.scenes.map((s) => s.image))].flatMap((id) => {
    const c = candidates.find((x) => x.id === id);
    return c ? [c] : [];
  });
}

/** Descripción del video normal (16:9): con capítulos y todos los créditos. */
export function buildDescription(input: DescriptionInput): string {
  const { publication: p } = input;
  return [
    p.title,
    "",
    p.hook,
    "",
    "Capítulos",
    ...p.chapters.map((c) => `${clock(input.starts[c.scene - 1] ?? 0)} ${c.title}`),
    "",
    "Fuentes",
    ...sourceLines(input),
    "",
    "Imágenes de archivo (Wikimedia Commons)",
    ...commonsImages(input).map(creditLine),
    "",
    ...recreationNotice(input),
    notice(input),
    "",
    p.hashtags.join(" "),
    "",
  ].join("\n");
}

/** Descripción del Short (9:16): sin capítulos (YouTube no los muestra), más corta, con #Shorts. */
export function buildShortDescription(input: DescriptionInput): string {
  const { publication: p } = input;
  return [
    p.title,
    "",
    p.hook,
    "",
    "Fuentes",
    ...sourceLines(input),
    "",
    "Imágenes de archivo: Wikimedia Commons (detalle de cada una en el video completo).",
    ...recreationNotice(input),
    notice(input),
    "",
    [...p.hashtags, "#Shorts"].join(" "),
    "",
  ].join("\n");
}

/** `creditos.txt`: las imágenes usadas con autor, licencia y página. */
export function buildCredits(script: Script, candidates: ImageCandidate[]): string {
  const used = usedImages(script, candidates);
  const made = used.filter(isRecreation);
  const commons = `Imágenes (Wikimedia Commons):\n${used
    .filter((c) => !isRecreation(c))
    .map(creditLine)
    .join("\n")}\n`;
  return made.length
    ? `${commons}\nRecreaciones con IA (no son imágenes de archivo):\n${made.map((c) => `- ${scenesOf(script, c.id)}: recreación con IA`).join("\n")}\n`
    : commons;
}

/** "Escena 2" or "Escenas 2 y 5": where an image is shown. */
function scenesOf(script: Script, image: string): string {
  const ns = script.scenes.flatMap((s, i) => (s.image === image ? [i + 1] : []));
  const list = ns.length > 1 ? `${ns.slice(0, -1).join(", ")} y ${ns.at(-1)}` : `${ns[0]}`;
  return `${ns.length > 1 ? "Escenas" : "Escena"} ${list}`;
}

/** The archive images the script uses: the ones credited to Commons. */
const commonsImages = ({ script, candidates }: DescriptionInput) =>
  usedImages(script, candidates).filter((c) => !isRecreation(c));

/** The line that says some scenes were made with AI (ADR 0036), when any is used. */
function recreationNotice({ script, candidates }: DescriptionInput): string[] {
  return usedImages(script, candidates).some(isRecreation) ? [RECREATIONS_NOTICE] : [];
}

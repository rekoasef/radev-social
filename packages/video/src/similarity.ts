// Control de parecido entre videos del mismo canal (ADR 0038). YouTube no monetiza los canales cuyos
// videos «parecen hechos con una plantilla»; quien revisa mira el canal entero. Esto compara cada
// video con los últimos del canal: el arranque del título, la miniatura, cómo arranca y cómo cierra,
// la forma con sus escenas, el gancho de la descripción y las imágenes de Commons. Solo avisa: no
// frena nada ni gasta IA. Compara palabras, no ideas: dos títulos que dicen lo mismo con otras
// palabras no se marcan. Sin I/O.
import { FORM_LABELS, VIDEO_BEATS, VIDEO_FORMS, type VideoBeat, type VideoForm } from "@radev/core";
import { z } from "zod";
import { cut } from "./text";

/** How many of the channel's latest videos are compared. */
export const SIMILARITY_WINDOW = 10;
/** From what share of shared words (Jaccard) two texts count as alike. */
export const ALIKE = { title: 0.5, thumbnail: 0.5, line: 0.5, hook: 0.4 } as const;
/** How many words have to match at the start for «empieza igual». */
export const SAME_START = { title: 3, line: 4 } as const;
/** From how many shared Commons images it is worth saying. */
export const SHARED_IMAGES = 3;
/** A pattern of the channel counts from this many videos with it known, if more than half share it. */
export const MOST = { min: 4 } as const;

/**
 * The shape of a title, beyond its words: «Nombre: frase», a question, or none worth saying.
 * Six of the first eight videos were «Nombre: frase» (2026-12-10).
 */
export function titleShape(v: { title: string }): string | undefined {
  const t = v.title.trim();
  if (t.endsWith("?") || t.startsWith("¿")) return "una pregunta";
  if (/^[^:]{2,60}:\s/.test(t)) return "«Nombre: frase»";
  return undefined;
}

/** What makes a video look like another one: what is compared. */
export type VideoFingerprint = {
  id: string;
  title: string;
  form?: VideoForm;
  beats?: VideoBeat[];
  /** The first scene's narration. */
  opening?: string;
  /** The last scene's narration (the question to the viewer). */
  closing?: string;
  /** The thumbnail's texts, in videos from before 2026-12-16 (the newer ones say their title). */
  thumbnail?: string;
  /** The thumbnail's small label («CASO REAL»), apart: alike across the channel, not in pairs. */
  kicker?: string;
  /** The description's hook. */
  hook?: string;
  /** The Commons pages of the images the video uses (recreations are not compared). */
  images: string[];
};

/** A video's documents, as the database gives them (`listChannelVideoDocs`). */
export type FingerprintSource = {
  id: string;
  title: string | null;
  topic: string;
  /** The latest `script` (or `draft`, before the images). */
  script: unknown;
  /** The `publication` of the latest `package`. */
  publication: unknown;
  /** Image id → Commons page, from the latest `images` (without recreations). */
  imagePages: Record<string, string> | null;
};

// Read loosely: an old document missing a field still gives what it has.
const scriptView = z.object({
  title: z.string().optional(),
  form: z.enum(VIDEO_FORMS).optional(),
  scenes: z
    .array(
      z.object({
        narration: z.string(),
        image: z.string().optional(),
        beat: z.enum(VIDEO_BEATS).optional(),
      }),
    )
    .min(1),
});
const publicationView = z.object({
  title: z.string().optional(),
  hook: z.string().optional(),
  thumbnail: z
    // Before 2026-12-16 the AI wrote these texts; now the thumbnail says the title (no texts).
    .object({ kicker: z.string().optional(), lines: z.array(z.string()).optional() })
    .optional(),
});

export function videoFingerprint(source: FingerprintSource): VideoFingerprint {
  const script = scriptView.safeParse(source.script);
  const publication = publicationView.safeParse(source.publication);
  const s = script.success ? script.data : null;
  const p = publication.success ? publication.data : null;
  const beats = s?.scenes.map((x) => x.beat);
  const pages = source.imagePages ?? {};
  const images = new Set<string>();
  for (const scene of s?.scenes ?? []) {
    const page = scene.image ? pages[scene.image] : undefined;
    if (page) images.add(page);
  }
  const thumb = p?.thumbnail;
  return {
    id: source.id,
    // What the viewer sees: the published title, else the script's.
    title: p?.title ?? s?.title ?? source.title ?? source.topic,
    // A long video has no form (ADR 0034); a short one from before the forms is a chronology.
    form: s?.form,
    beats: beats?.every((b): b is VideoBeat => b !== undefined) ? beats : undefined,
    opening: s?.scenes[0]?.narration,
    closing: s && s.scenes.length > 1 ? s.scenes[s.scenes.length - 1]?.narration : undefined,
    // The kicker repeats by design more often (a year, a label): it is compared on its own.
    thumbnail: thumb?.lines ? thumb.lines.join(" ") : undefined,
    kicker: thumb?.kicker,
    hook: p?.hook,
    images: [...images],
  };
}

// ───────────── comparing words ─────────────

const MONTHS =
  /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/g;

/** Lowercase, without accents or signs; every number and month is «#» (another date, same shape). */
export const shapeWords = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\d[\d.,]*/g, " # ")
    .replace(/[^a-z#]+/g, " ")
    .replace(MONTHS, "#")
    .trim()
    .split(" ")
    .filter(Boolean);

const STOPWORDS = new Set(
  (
    "el la los las un una unos unas de del al a y e o u que en por para con sin se su sus es son fue " +
    "era lo le les me te nos ya muy mas pero ni como cuando donde quien este esta estos estas ese esa " +
    "eso esos esas aquel hay ha han fue fueron tu vos"
  ).split(" "),
);

/** The words that carry meaning: no articles, prepositions or numbers. */
const contentWords = (text: string) =>
  new Set(shapeWords(text).filter((w) => w !== "#" && w.length > 2 && !STOPWORDS.has(w)));

/** Shared words over all the words of both (0 to 1). Too few words to tell: 0. */
export function jaccard(a: string, b: string): number {
  const x = contentWords(a);
  const y = contentWords(b);
  if (x.size < 2 || y.size < 2) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

/** The first `n` words if both start the same way (numbers count as the same), else null. */
export function sameStart(a: string, b: string, n: number): string | null {
  const x = shapeWords(a).slice(0, n);
  const y = shapeWords(b).slice(0, n);
  if (x.length < n || y.length < n || x.join(" ") !== y.join(" ")) return null;
  // The words as written in `a`, for the notice.
  return a.split(/\s+/).slice(0, n).join(" ");
}

// ───────────── the check ─────────────

/** A video of the channel this one looks like, and why. */
export type SimilarVideo = { id: string; title: string; reasons: string[] };

export type SimilarityReport = {
  /** Each earlier video this one looks like, most recent first. */
  videos: SimilarVideo[];
  /** What repeats across the channel, beyond pairs (one form for most videos). */
  channel: string[];
};

const alikeLine = (what: string, a?: string, b?: string): string | null => {
  if (!a || !b) return null;
  const start = sameStart(a, b, SAME_START.line);
  if (start) return `${what} igual («${start}…»)`;
  return jaccard(a, b) >= ALIKE.line ? `${what} casi con las mismas palabras` : null;
};

/** Why `current` looks like `other`; empty if it does not. */
export function whyAlike(current: VideoFingerprint, other: VideoFingerprint): string[] {
  const reasons: string[] = [];
  const start = sameStart(current.title, other.title, SAME_START.title);
  if (start) reasons.push(`el título empieza igual («${start}…»)`);
  else if (jaccard(current.title, other.title) >= ALIKE.title)
    reasons.push("el título tiene casi las mismas palabras");
  if (
    current.thumbnail &&
    other.thumbnail &&
    jaccard(current.thumbnail, other.thumbnail) >= ALIKE.thumbnail
  )
    reasons.push("la miniatura dice casi lo mismo");
  const opening = alikeLine("arranca", current.opening, other.opening);
  if (opening) reasons.push(opening);
  const closing = alikeLine("cierra", current.closing, other.closing);
  if (closing) reasons.push(closing);
  if (current.hook && other.hook && jaccard(current.hook, other.hook) >= ALIKE.hook)
    reasons.push("el gancho de la descripción se parece mucho");
  if (
    current.form &&
    current.form === other.form &&
    current.beats &&
    other.beats &&
    current.beats.join() === other.beats.join()
  )
    reasons.push(
      `misma forma (${FORM_LABELS[current.form]}) con las mismas escenas en el mismo orden`,
    );
  const shared = current.images.filter((i) => other.images.includes(i)).length;
  if (shared >= SHARED_IMAGES) reasons.push(`repite ${shared} imágenes`);
  return reasons;
}

/**
 * Compares a video with the channel's latest ones (`recent`, most recent first, without it).
 * Only notices: what to do with them is the operator's call.
 */
export function checkSimilarity(
  current: VideoFingerprint,
  recent: VideoFingerprint[],
): SimilarityReport {
  const window = recent.filter((r) => r.id !== current.id).slice(0, SIMILARITY_WINDOW);
  const videos = window
    .map((other) => ({ id: other.id, title: other.title, reasons: whyAlike(current, other) }))
    .filter((v) => v.reasons.length > 0);

  const channel: string[] = [];
  const all = [current, ...window];
  // What most of the channel shares with this one: the pairs do not show it (each pair differs).
  const most = (
    pick: (v: VideoFingerprint) => string | undefined,
    say: (n: number, of: number) => string,
  ) => {
    const mine = pick(current);
    if (!mine) return;
    const known = all.filter((v) => pick(v) !== undefined);
    const same = known.filter((v) => pick(v) === mine).length;
    if (known.length >= MOST.min && same * 2 > known.length) channel.push(say(same, known.length));
  };
  // One form for most of the channel (the rotation only avoids the last two, ADR 0030).
  most(
    (v) => v.form,
    (n, of) =>
      `${n} de los últimos ${of} videos son ${current.form ? FORM_LABELS[current.form] : ""}: el canal cuenta casi siempre igual.`,
  );
  most(
    (v) => (v.kicker ? shapeWords(v.kicker).join(" ") : undefined),
    (n, of) =>
      `${n} de las últimas ${of} miniaturas llevan la misma etiqueta («${current.kicker}»).`,
  );
  most(
    // Every title has a shape: one without a named one counts, and never matches.
    (v) => titleShape(v) ?? "",
    (n, of) => `${n} de los últimos ${of} títulos tienen la misma forma (${titleShape(current)}).`,
  );
  return { videos, channel };
}

// ───────────── telling the AI (prevention) ─────────────

/**
 * What the Script office is told about the channel's latest videos, so it starts, closes and is
 * titled another way. Empty when there are none.
 */
export function recentScriptsOrder(recent: VideoFingerprint[], max = 6): string {
  const lines = recent
    .slice(0, max)
    .map(
      (v) =>
        `- «${cut(v.title, 80)}»${v.opening ? ` · arranca: «${cut(v.opening, 110)}»` : ""}${
          v.closing ? ` · cierra: «${cut(v.closing, 110)}»` : ""
        }`,
    );
  if (!lines.length) return "";
  return `\nLos últimos videos del canal se titularon, arrancaron y cerraron así. El tuyo tiene que titularse, arrancar y cerrar de otra manera: otra estructura, no solo otras palabras (no copies sus primeras palabras ni sus preguntas finales).\n${lines.join("\n")}`;
}

/** What the Publication office is told: the latest titles, thumbnails and hooks. */
export function recentPackagesOrder(recent: VideoFingerprint[], max = 6): string {
  const lines = recent
    .slice(0, max)
    .map(
      (v) =>
        `- «${cut(v.title, 80)}»${v.thumbnail ? ` · miniatura: «${[v.kicker, v.thumbnail].filter(Boolean).join(" / ")}»` : ""}${
          v.hook ? ` · gancho: «${cut(v.hook, 110)}»` : ""
        }`,
    );
  if (!lines.length) return "";
  return `\nAsí se publicaron los últimos videos del canal. Tu título, tu miniatura y tu gancho tienen que ser distintos: otra estructura, no solo otras palabras (no empieces el título como ninguno de estos).\n${lines.join("\n")}`;
}

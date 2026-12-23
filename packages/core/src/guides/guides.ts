import { normalizeBrandDocument } from "../brands/documents";

// The operator's guides (ADR 0041): texts with his criteria that the AI reads in the requests of
// one kind of work, after the platform's instructions (which win if they contradict). They are
// plain text: nothing is run. A guide is for one brand or, without one, for all of them.

/** The works a guide can be for: each one is one or more requests to the AI. */
export const GUIDE_WORKS = [
  "ideas",
  "script",
  "images",
  "package",
  "recording",
  "camera",
  "takes",
] as const;
export type GuideWork = (typeof GUIDE_WORKS)[number];

export const GUIDE_WORK_INFO: Record<GuideWork, { label: string; hint: string }> = {
  ideas: {
    label: "Ideas de videos",
    hint: "Qué temas proponer y cuáles no, para quién, qué tipo de historia.",
  },
  script: {
    label: "Guion",
    hint: "Cómo se cuenta un video documental: el gancho, el ritmo, las frases, el cierre.",
  },
  images: {
    label: "Imágenes",
    hint: "Qué imágenes de archivo elegir para cada escena y cuáles evitar.",
  },
  package: {
    label: "Título y descripción",
    hint: "Cómo son los títulos y la descripción, de los documentales (también los capítulos) y de tus ediciones (también los hashtags).",
  },
  recording: {
    label: "Guion para grabar",
    hint: "Lo que decís a cámara antes de grabar: cómo arrancar, el tono, qué decir y qué no, cómo cerrar.",
  },
  camera: {
    label: "Corte a cámara",
    hint: "Videos donde hablás a cámara: qué se corta, el ritmo, las tomas encima, los carteles, los gráficos y la música.",
  },
  takes: {
    label: "Edición de tomas",
    hint: "Videos armados con tus tomas sin hablar a cámara: el orden, el ritmo, los textos y la música.",
  },
};

/** One guide's text: long enough for a page of criteria, short enough not to bury the task. */
export const MAX_GUIDE_CHARS = 3000;
export const MAX_GUIDE_TITLE_CHARS = 80;
/** Active guides of one work, counting every brand's: each one adds to every request. */
export const MAX_ACTIVE_GUIDES = 6;

export function isGuideWork(value: unknown): value is GuideWork {
  return typeof value === "string" && (GUIDE_WORKS as readonly string[]).includes(value);
}

/** A guide's text as it is stored: the same as a brand document (line endings, trailing spaces). */
export function normalizeGuide(content: string): string {
  return normalizeBrandDocument(stripFrontmatter(content));
}

/** A pasted SKILL.md starts with a `---` block (name, description): it is not criteria. */
function stripFrontmatter(content: string): string {
  const text = content.replace(/^\uFEFF/, "");
  const match = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  return match ? text.slice(match[0].length) : text;
}

/** Characters of a guide's text, as the panel counts them (the final line break is not one). */
export function guideLength(content: string): number {
  return [...normalizeGuide(content).trimEnd()].length;
}

export function normalizeGuideTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim();
}

/** What is wrong with a guide to be saved, or null. */
export function guideProblem(input: { title: string; content: string }): string | null {
  const title = normalizeGuideTitle(input.title);
  if (title === "") return "Ponele un título.";
  if ([...title].length > MAX_GUIDE_TITLE_CHARS) {
    return `El título tiene más de ${MAX_GUIDE_TITLE_CHARS} caracteres.`;
  }
  const content = normalizeGuide(input.content);
  if (content === "") return "La guía está vacía.";
  if (guideLength(content) > MAX_GUIDE_CHARS) {
    return `La guía tiene más de ${MAX_GUIDE_CHARS.toLocaleString("es-AR")} caracteres: dejá lo importante.`;
  }
  return null;
}

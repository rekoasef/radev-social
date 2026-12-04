// Recreaciones con IA (ADR 0036): el prompt que el operador pega en ChatGPT para crear la imagen de
// una escena que ninguna foto muestra. Lo arma esta plantilla, sin pedirle nada a Claude: ChatGPT
// interpreta la narración. Nunca pide la cara de una persona real ni suma detalles nuevos.
import type { ImageCandidate } from "./images";

/** El crédito en pantalla y en la descripción de una imagen subida por el operador. */
export const RECREATION_CREDIT = "Recreación con IA";

export type RecreationInput = {
  /** El tema del video. */
  topic: string;
  /** El resumen del dossier: solo para la época y el lugar (el dossier no los tiene aparte). */
  summary?: string;
  /** La narración de cada escena del guion, en orden. */
  narrations: readonly string[];
  /** La escena a recrear, desde 0. */
  scene: number;
};

/** What the operator can upload (ADR 0036). ChatGPT gives a PNG of ~1536 × 1024. */
export const RECREATION_EXTENSIONS = ["jpg", "jpeg", "png", "webp"] as const;
export const RECREATION_MAX_BYTES = 15 * 1024 * 1024;
/** Narrower than this looks blurry in a 1080 px video. */
export const RECREATION_MIN_WIDTH = 800;

/** Where an upload is kept, relative to the video's folder: a new name every time. */
export const recreationUploadPath = (stamp: number, extension: string) =>
  `own/recreations/${stamp}.${extension === "jpeg" ? "jpg" : extension}`;

/** The extension of an image we accept, or why not. */
export function checkRecreationFile(
  name: string,
  size: number,
): { ok: true; extension: string } | { ok: false; message: string } {
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (!(RECREATION_EXTENSIONS as readonly string[]).includes(extension)) {
    return { ok: false, message: "Subí una imagen JPG, PNG o WebP." };
  }
  if (size === 0) return { ok: false, message: "El archivo está vacío." };
  if (size > RECREATION_MAX_BYTES) {
    return {
      ok: false,
      message: `La imagen pesa más de ${RECREATION_MAX_BYTES / 1024 / 1024} MB.`,
    };
  }
  return { ok: true, extension };
}

/** The prompt to create the image of one scene by hand in ChatGPT. */
export function recreationPrompt(input: RecreationInput): string {
  const { narrations, scene } = input;
  const own = narrations[scene];
  if (own === undefined) throw new Error(`La escena ${scene + 1} no existe.`);
  const before = narrations[scene - 1];
  const after = narrations[scene + 1];
  return [
    "Creá una imagen para una escena de un video documental.",
    "",
    `Tema del video: ${input.topic.trim()}`,
    ...(input.summary?.trim()
      ? [`Contexto (solo para saber la época y el lugar; no lo dibujes): ${input.summary.trim()}`]
      : []),
    "",
    `Lo que dice el narrador en esta escena: «${own.trim()}»`,
    ...(before ? [`Lo que dijo justo antes (contexto): «${before.trim()}»`] : []),
    ...(after ? [`Lo que dice justo después (contexto): «${after.trim()}»`] : []),
    "",
    "Qué mostrar:",
    "- Solo lo que dice el narrador en esta escena: el objeto, el lugar o el ambiente. Nada que la narración no diga: sin detalles, personas ni hechos nuevos.",
    "- Fiel a la época y al lugar de la historia (ropa, objetos, edificios, tecnología).",
    "- Nunca la cara de una persona real. Si aparecen personas, que sean anónimas: de espaldas, lejos o en sombra, sin rasgos reconocibles.",
    "",
    "Estilo:",
    "- Foto documental de archivo, realista, como tomada en esa época (si es antes de la fotografía, como una foto actual de una reconstrucción fiel).",
    "- Horizontal, proporción 3:2, con lo importante en el centro: la imagen también se recorta en vertical.",
    "- Sin texto, letras, números, logos ni marcas de agua.",
    "- Sin sangre explícita ni violencia gráfica: sugerila (una mancha, una sombra) en vez de mostrarla.",
  ].join("\n");
}

/** A candidate the operator made with AI (ADR 0036): no author, licence or Commons page. */
export const isRecreation = (c: Pick<ImageCandidate, "recreation">) => c.recreation === true;

/** The `images` entry of a recreation the operator uploaded (`file`, the upload itself). */
export function recreationCandidate(
  id: string,
  file: string,
  size: { width: number; height: number },
): ImageCandidate {
  return {
    id,
    title: RECREATION_CREDIT,
    description: "Imagen creada con IA por el operador.",
    date: "",
    author: "",
    license: "",
    page: "",
    file,
    width: size.width,
    height: size.height,
    recreation: true,
  };
}

import { z } from "zod";
import type { ImageCandidate } from "./images";
import { type Publication, packagePublicationSchema } from "./publication";

// El documento `package` de la oficina de Publicación: lo que se sube a YouTube (título, gancho,
// capítulos, las descripciones) y dónde quedaron las miniaturas. Es lo que baja el operador. Tiene
// solo lo de los formatos del video (ADR 0039).

export const packageDocSchema = z
  .object({
    publication: packagePublicationSchema,
    /** La descripción del video normal (16:9): con capítulos y todos los créditos. Un video solo Short no la tiene. */
    descriptionNormal: z.string().optional(),
    /** La del Short (9:16): sin capítulos, con #Shorts. Un largo o uno solo 16:9 no la tiene. */
    descriptionShort: z.string().optional(),
    credits: z.string(),
    /**
     * Huella de lo que leyó la IA (el guion y los formatos). Si no cambió y el operador no pidió
     * nada, la publicación se reutiliza (ADR 0040). Los paquetes viejos no la tienen.
     */
    basis: z.string().optional(),
    /** Relativo a la carpeta del video, una por formato del video. */
    thumbnails: z
      .object({ "9x16": z.string().optional(), "16x9": z.string().optional() })
      .refine((t) => t["9x16"] || t["16x9"], "Falta la miniatura."),
  })
  .refine((d) => d.descriptionNormal || d.descriptionShort, "Falta la descripción.");
export type PackageDoc = z.infer<typeof packageDocSchema>;

export type ThumbnailProps = {
  format: "16x9" | "9x16";
  /** Archivo de la imagen, relativo a la carpeta del video (`images/i05.jpg`). */
  image: string;
  /** alto / ancho de la imagen */
  aspect: number;
  view: { cx: number; cy: number; vw: number };
  /** El título del video: la miniatura dice eso y nada más. */
  title: string;
  accent: string;
};

/**
 * Los datos de una miniatura. En 16:9 una foto vertical se recorta a una franja: se abre el encuadre
 * y el sujeto se corre a la derecha, lejos del texto (lección de V0).
 */
export function thumbnailProps(
  publication: Publication,
  image: ImageCandidate,
  format: "16x9" | "9x16",
): ThumbnailProps {
  const t = publication.thumbnail;
  const aspect = image.height / image.width;
  const view =
    format === "16x9" && aspect > 1.1
      ? { cx: Math.max(0, t.cx - 0.08), cy: t.cy - 0.03, vw: Math.min(1, t.vw * 1.7) }
      : { cx: t.cx, cy: t.cy, vw: t.vw };
  return {
    format,
    image: image.file,
    aspect,
    view,
    title: publication.title,
    accent: t.accent,
  };
}

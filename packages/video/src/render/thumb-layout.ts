// Medidas de la miniatura, sin React (con tests).

/**
 * Dónde va la imagen. En vertical, una foto apaisada recortada a 9:16 queda en un pedazo borroso o
 * en puro cielo: ocupa solo la parte de arriba y el texto va debajo.
 */
export function thumbImageBox({
  format,
  aspect,
  width,
  height,
}: {
  format: "16x9" | "9x16";
  /** alto / ancho de la imagen */
  aspect: number;
  width: number;
  height: number;
}): { width: number; height: number } {
  const landscape = aspect < 1.1;
  return { width, height: format === "9x16" && landscape ? Math.round(height * 0.66) : height };
}

// Ancho de cada mayúscula en peso 900, en partes del tamaño. Con un promedio único, una palabra de
// letras anchas («TUTANKAMÓN») se salía del cuadro.
const NARROW = /[IÍJ1.,:;!¡' ]/;
const WIDE = /[MW]/;
const MID_WIDE = /[ABCDGHKNOQRUVXYÁÓÚÑ0-9?¿$]/;
const advance = (c: string) =>
  NARROW.test(c) ? 0.34 : WIDE.test(c) ? 0.92 : MID_WIDE.test(c) ? 0.72 : 0.64;

/** El ancho estimado de una línea, en partes del tamaño (con el bloque del resaltado). */
export const lineWidth = (line: string) =>
  [...line.toUpperCase()].reduce((sum, c) => sum + advance(c), 0.2);

/** El texto más grande que entra: manda la línea más ancha. */
export function thumbTextSize({
  format,
  lines,
  width,
}: {
  format: "16x9" | "9x16";
  lines: readonly string[];
  width: number;
}): number {
  const fits = width / Math.max(1, ...lines.map(lineWidth));
  // El alto: en horizontal, tres líneas tienen que dejar lugar a la etiqueta de arriba.
  const max = format === "16x9" ? (lines.length > 2 ? 140 : 190) : 230;
  return Math.floor(Math.min(max, fits));
}

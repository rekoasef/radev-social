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

// ───────────── el título en la miniatura ─────────────

/**
 * La miniatura dice el título del video, no otra cosa (pedido del operador, 2026-12-16). Lo que va
 * antes de los dos puntos es el tema («Vasena, 1919») y va gigante; el resto, debajo y más chico.
 * Sin dos puntos, el título entero es el tema.
 */
export function splitTitle(title: string): { head: string; tail: string } {
  const at = title.indexOf(":");
  const tail = at > 0 ? title.slice(at + 1).trim() : "";
  return tail ? { head: title.slice(0, at).trim(), tail } : { head: title.trim(), tail: "" };
}

/** Las palabras repartidas en `n` renglones con el renglón más ancho lo más angosto posible. */
export function balancedLines(text: string, n: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (n <= 1 || words.length <= 1) return [words.join(" ")];
  const count = Math.min(n, words.length);
  let best: string[] = [words.join(" ")];
  let bestWidth = Number.POSITIVE_INFINITY;
  let bestUneven = Number.POSITIVE_INFINITY;
  // Pocas palabras y hasta 3 renglones: se prueban todos los cortes.
  const walk = (from: number, left: number, acc: string[]) => {
    if (left === 1) {
      const lines = [...acc, words.slice(from).join(" ")];
      const widths = lines.map(lineWidth);
      const widest = Math.max(...widths);
      // Con el mismo ancho, los renglones más parejos: que no quede un «que» solo.
      const uneven = widths.reduce((sum, w) => sum + (widest - w) ** 2, 0);
      if (widest < bestWidth || (widest === bestWidth && uneven < bestUneven)) {
        bestWidth = widest;
        bestUneven = uneven;
        best = lines;
      }
      return;
    }
    for (let end = from + 1; end <= words.length - left + 1; end++) {
      walk(end, left - 1, [...acc, words.slice(from, end).join(" ")]);
    }
  };
  walk(0, count, []);
  return best;
}

export type ThumbTitleBlock = { lines: string[]; size: number };
export type ThumbTitle = { head: ThumbTitleBlock; tail: ThumbTitleBlock | null; gap: number };

const LIMITS = {
  // Alto que puede ocupar el texto: en horizontal, que la imagen se siga viendo arriba; en vertical,
  // la franja entre la imagen y los botones de YouTube.
  "16x9": { headMax: 170, tailMax: 84, height: 430 },
  "9x16": { headMax: 230, tailMax: 112, height: 600 },
} as const;

const blockHeight = (b: ThumbTitleBlock) =>
  b.lines.length * b.size + (b.lines.length - 1) * b.size * 0.06;

/**
 * Cómo entra el título: cuántos renglones lleva cada parte y de qué tamaño. Gana la opción que entra
 * en el ancho y en el alto con el texto más grande, contando doble el resto (es el más chico).
 */
export function thumbTitleLayout({
  format,
  title,
  width,
}: {
  format: "16x9" | "9x16";
  title: string;
  width: number;
}): ThumbTitle {
  const { head, tail } = splitTitle(title);
  const limit = LIMITS[format];
  const fit = (lines: string[], max: number): ThumbTitleBlock => ({
    lines,
    size: Math.floor(Math.min(max, width / Math.max(1, ...lines.map(lineWidth)))),
  });
  let best: ThumbTitle | undefined;
  let bestScore = -1;
  // El tema no se parte («Vasena, / 1919») si en un renglón ya se lee grande.
  const oneLine = fit([head], limit.headMax).size >= limit.headMax / 2;
  const headLines = oneLine ? 1 : tail ? 2 : 3;
  for (let h = 1; h <= headLines; h++) {
    const headBlock = fit(balancedLines(head, h), limit.headMax);
    for (let t = tail ? 1 : 0; t <= (tail ? 3 : 0); t++) {
      const tailBlock = tail
        ? fit(balancedLines(tail, t), Math.min(limit.tailMax, headBlock.size * 0.6))
        : null;
      const gap = tailBlock ? Math.round(headBlock.size * 0.2) : 0;
      const height = blockHeight(headBlock) + gap + (tailBlock ? blockHeight(tailBlock) : 0);
      // Si no entra de alto, todo se achica en la misma proporción.
      const k = Math.min(1, limit.height / height);
      const option: ThumbTitle = {
        head: { lines: headBlock.lines, size: Math.floor(headBlock.size * k) },
        tail: tailBlock ? { lines: tailBlock.lines, size: Math.floor(tailBlock.size * k) } : null,
        gap: Math.round(gap * k),
      };
      // El resto también se tiene que leer: no vale agrandar el tema dejándolo diminuto.
      const score = option.head.size + 2 * (option.tail?.size ?? 0);
      if (score > bestScore) {
        bestScore = score;
        best = option;
      }
    }
  }
  if (!best) throw new Error("título vacío");
  return best;
}

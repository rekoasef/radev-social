// Videos largos (ADR 0034): el índice, juntar los dossiers de cada capítulo y darle a cada capítulo
// solo lo suyo. Sin I/O. Los controles del guion largo están en `script.ts`.
import type { Dossier, Outline, Research } from "./dossier";

/** Los límites de un largo (ADR 0034). */
export const LONG = {
  chapters: { min: 3, max: 4 },
  /** Narración del video entero, en caracteres (~14 por segundo: 5,4 a 8,3 minutos). */
  characters: { min: 4500, max: 7000 },
  /** Narración de un capítulo: el piso y el techo de cualquier capítulo (ver `chapterCharacters`). */
  chapterCharacters: { min: 1100, max: 2100 },
  chapterScenes: { min: 10, max: 18 },
  /** El aporte del operador va en una escena de cada uno de los dos últimos capítulos. */
  contributionChapters: 2,
} as const;

/**
 * Cuántos caracteres puede tener cada capítulo de un video de `chapters` capítulos, para que el
 * total caiga entre 4.500 y 7.000 si todos cumplen: con 3, 1.500 a 2.100; con 4, 1.125 a 1.750.
 */
export function chapterCharacters(chapters: number): { min: number; max: number } {
  return {
    min: Math.max(LONG.chapterCharacters.min, Math.ceil(LONG.characters.min / chapters)),
    max: Math.min(LONG.chapterCharacters.max, Math.floor(LONG.characters.max / chapters)),
  };
}

/** Si el capítulo `index` (0 = el primero) lleva el aporte del operador. */
export function chapterCarriesContribution(index: number, chapters: number): boolean {
  return index >= chapters - LONG.contributionChapters;
}

/** Errores de sentido del índice (vacío = bien). */
export function checkOutline(o: Outline): string[] {
  const errors: string[] = [];
  const questions = [o.question, ...o.chapters.map((c) => c.question)];
  questions.forEach((q, i) => {
    if (!q.trim().endsWith("?")) {
      errors.push(
        i === 0
          ? "question › tiene que ser una pregunta (termina en «?»)"
          : `chapters.${i - 1}.question › tiene que ser una pregunta (termina en «?»)`,
      );
    }
  });
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const seen = new Set<string>();
  o.chapters.forEach((c, i) => {
    const key = norm(c.question);
    if (seen.has(key)) errors.push(`chapters.${i}.question › repite la pregunta de otro capítulo`);
    seen.add(key);
  });
  return errors;
}

/**
 * Junta el dossier de cada capítulo en uno: renumera hechos y citas (F1…, C1…) en orden, anota qué
 * hechos son de cada capítulo y suma las disputas y lo no confirmado sin repetir.
 */
export function mergeDossiers(
  topic: string,
  outline: Outline,
  parts: readonly Research[],
): Dossier {
  let facts = 0;
  let quotes = 0;
  const merged: Dossier = {
    topic,
    summary: outline.summary,
    facts: [],
    quotes: [],
    disputed: [],
    unconfirmed: [],
    outline,
    chapters: [],
  };
  const points = new Set<string>();
  const unconfirmed = new Set<string>();
  for (const part of parts) {
    const ids = new Map<string, string>();
    const chapter = { facts: [] as string[], quotes: [] as string[] };
    for (const f of part.facts) {
      const id = `F${++facts}`;
      ids.set(f.id, id);
      chapter.facts.push(id);
      merged.facts.push({ ...f, id });
    }
    for (const q of part.quotes) {
      const id = `C${++quotes}`;
      chapter.quotes.push(id);
      merged.quotes.push({ ...q, id });
    }
    for (const d of part.disputed) {
      if (points.has(d.point)) continue;
      points.add(d.point);
      merged.disputed.push(d);
    }
    for (const u of part.unconfirmed) unconfirmed.add(u);
    merged.chapters?.push(chapter);
  }
  merged.unconfirmed = [...unconfirmed];
  return merged;
}

/**
 * Lo que recibe el guionista de un capítulo: los hechos y las citas de ese capítulo, y del resto del
 * dossier solo el resumen, las disputas y lo no confirmado (valen para todo el video). Los hechos que
 * Fuentes sacó (`usableDossier`) ya no están en `dossier.facts`.
 */
export function chapterDossier(dossier: Dossier, index: number): Dossier {
  const chapter = dossier.chapters?.[index];
  if (!chapter) return dossier;
  const facts = new Set(chapter.facts);
  const quotes = new Set(chapter.quotes);
  const { chapters: _, ...rest } = dossier;
  return {
    ...rest,
    facts: dossier.facts.filter((f) => facts.has(f.id)),
    quotes: dossier.quotes.filter((q) => quotes.has(q.id)),
  };
}

/** Los índices de escena de cada capítulo: de su `start` al `start` del siguiente. */
export function chapterRanges(
  chapters: readonly { start: number }[],
  scenes: number,
): { from: number; to: number }[] {
  return chapters.map((c, i) => ({ from: c.start, to: chapters[i + 1]?.start ?? scenes }));
}

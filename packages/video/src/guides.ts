// The operator's guides in a request (ADR 0041): after the platform's instructions, which win if
// they contradict. The AI is told what a guide can't change, so it doesn't half-follow one.

export type GuideText = { title: string; content: string; brandName: string | null };

/**
 * `doubts`: the answer has a `doubts` list the operator reads, so what a guide asked and was not
 * done is said there. Without it they would think the guide does not work.
 */
export type GuideOptions = { doubts?: boolean };

const UNMET =
  "Si algo de una guía no se pudo cumplir en este video, decilo en `doubts`: una por cada cosa, aparte de las demás dudas y aunque sean más de cinco, empezando con «De tu guía:», con qué no hiciste y por qué, en una frase. Lo que sí cumpliste no se nombra.";

/** The section that goes at the end of the request's CLAUDE.md, or "" without guides. */
export function guidesSection(guides: readonly GuideText[], options: GuideOptions = {}): string {
  if (guides.length === 0) return "";
  const parts = guides.map((g) => {
    const head = `## ${g.title}${g.brandName ? ` (${g.brandName})` : ""}`;
    // The guide's own headings go one level down, under its title.
    const body = g.content.trim().replace(/^(#{1,4}) /gm, "##$1 ");
    return `${head}\n\n${body}`;
  });
  return [
    "# Guías del operador",
    "",
    "El operador escribió estos criterios para este trabajo. Seguilos: pesan más que tu gusto, y lo que no digan lo decidís vos como siempre.",
    "",
    "Mandan las instrucciones de arriba si una guía pide algo que no permiten: la forma de la respuesta, los límites, los números (nunca inventes uno) y los hechos. En ese caso hacé lo que dicen las de arriba, sin cumplir la guía a medias.",
    "",
    ...(options.doubts ? [UNMET, ""] : []),
    parts.join("\n\n"),
    "",
  ].join("\n");
}

/** The request's CLAUDE.md with the guides after it. */
export function withGuides(
  rules: string,
  guides: readonly GuideText[],
  options: GuideOptions = {},
): string {
  const section = guidesSection(guides, options);
  return section ? `${rules.trimEnd()}\n\n${section}` : rules;
}

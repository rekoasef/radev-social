import {
  checkDossier,
  checkOutline,
  mergeDossiers,
  OUTLINE_RULES,
  type Outline,
  outlineSchema,
  PROMPT_VERSION,
  RESEARCH_RULES,
  type Research,
  researchSchema,
} from "@radev/video";
import type { AiAnswer } from "../ai";
import {
  failedAi,
  type Office,
  type OfficeContext,
  OfficeFailure,
  type OfficeResult,
} from "../office";
import { loadCheckpoint, saveCheckpoint } from "./checkpoint";

// Oficina 1, Investigación: `claude -p` con búsqueda web arma el dossier (hechos con fuente). Si no
// pasa los controles (datos de prueba, pocos sitios…), se le pide una vez que lo corrija con el dossier
// anterior a la vista: rehacer la búsqueda entera costaba lo mismo que la primera vez. Si no cumplía
// el formato no hay dossier que corregir y se pide de nuevo (V0-13).
// Un video largo (ADR 0034) primero arma el índice (la pregunta de cada capítulo) y después investiga
// cada capítulo por separado; el código junta los dossiers. Cada parte terminada queda guardada.

const SHORT_TASK = (topic: string, language: string) =>
  JSON.stringify(
    {
      tema: topic,
      idioma: language,
      para:
        "Video de 1,5–2,5 min (15–22 escenas): hace falta material para contar la historia entera, " +
        "no solo el hecho: antecedentes y protagonistas, la preparación, el hecho paso a paso, cómo " +
        "se descubrió o investigó, qué pasó después y el dato final que sorprende. Apuntá a 20–30 " +
        "hechos y todas las citas textuales que encuentres.",
    },
    null,
    1,
  );

/** The task of one chapter of a long video: its question, and what the ones before already have. */
const CHAPTER_TASK = (
  topic: string,
  language: string,
  outline: Outline,
  index: number,
  before: readonly Research[],
) =>
  JSON.stringify(
    {
      tema: topic,
      idioma: language,
      para:
        `Capítulo ${index + 1} de ${outline.chapters.length} de un video largo (5 a 8 minutos; ` +
        "10 a 16 escenas por capítulo). Investigá a fondo SOLO lo que hace falta para contestar " +
        "la pregunta de este capítulo: qué pasó, por qué, cómo funciona, cómo se supo (el estudio o " +
        "el documento y qué encontró), con fechas, nombres, cifras y citas. Apuntá a 15–25 hechos. " +
        "Lo de `yaJuntado` ya lo tiene otro capítulo: no lo repitas.",
      preguntaDelVideo: outline.question,
      capitulo: outline.chapters[index],
      otrosCapitulos: outline.chapters
        .map((c, i) => ({ capitulo: i + 1, pregunta: c.question }))
        .filter((_, i) => i !== index),
      yaJuntado: before.flatMap((part) => part.facts.map((f) => f.claim)),
    },
    null,
    1,
  );

const list = (problems: string[]) => problems.map((p) => `- ${p}`).join("\n");

type Found<T> = { ok: true; data: T; runId: string };

/** One research run, with one more try to fix what the checks found. */
async function investigate(
  ctx: OfficeContext,
  task: string,
  options: { detail?: string; maxTurns: number },
): Promise<Found<Research> | OfficeResult> {
  let problems: string[] = [];
  /** The dossier the checks rejected, for the AI to fix instead of starting over. */
  let previous: Research | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    await ctx.progress({ attempt, attempts: 2, problems, detail: options.detail });
    const answer: AiAnswer<Research> = await ctx.ai.run(ctx.video, {
      task: "video.research",
      prompt:
        attempt === 1
          ? "Investigá el tema de `task.json` y devolvé el dossier."
          : previous
            ? `Tu dossier anterior (\`anterior.json\`) no pasó estos controles:\n${list(problems)}\nCorregí solo eso: buscá lo que falta y devolvé el dossier COMPLETO, manteniendo lo que estaba bien. No rehagas la investigación entera.`
            : `Tu respuesta anterior no cumplía el formato:\n${list(problems)}\nInvestigá el tema de \`task.json\` y devolvé el dossier.`,
      files: {
        "CLAUDE.md": RESEARCH_RULES,
        "task.json": task,
        ...(previous ? { "anterior.json": JSON.stringify(previous) } : {}),
      },
      schema: researchSchema,
      tools: ["WebSearch", "WebFetch"],
      effort: "low",
      // a fix needs a few searches, not the whole investigation
      maxTurns: previous ? 20 : options.maxTurns,
      timeoutMs: 15 * 60_000,
    });
    if (!answer.ok) {
      if (answer.error.kind === "validation" && attempt < 2) {
        problems = answer.error.issues;
        continue;
      }
      return failedAi(answer.error, "La investigación");
    }
    problems = checkDossier(answer.data);
    if (problems.length === 0) return { ok: true, data: answer.data, runId: answer.runId };
    previous = answer.data;
    await ctx.ai.reject(answer.runId, problems);
    ctx.log.warn("dossier rejected by the checks", { attempt, problems });
  }
  throw new OfficeFailure(`El dossier no pasó los controles: ${problems.join(" | ")}`);
}

/** The index of a long video: the question of the video and of each chapter. */
async function makeOutline(ctx: OfficeContext): Promise<Found<Outline> | OfficeResult> {
  let problems: string[] = [];
  let previous: Outline | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    await ctx.progress({ attempt, attempts: 2, problems, detail: "Armando el índice" });
    const answer: AiAnswer<Outline> = await ctx.ai.run(ctx.video, {
      task: "video.research",
      prompt: previous
        ? `Tu índice anterior (\`anterior.json\`) tiene estos errores; devolvelo corregido, sin volver a investigar:\n${list(problems)}`
        : problems.length
          ? `Tu respuesta anterior no cumplía el formato:\n${list(problems)}\nArmá el índice del tema de \`task.json\`.`
          : "Armá el índice del video sobre el tema de `task.json`.",
      files: {
        "CLAUDE.md": OUTLINE_RULES,
        "task.json": JSON.stringify({ tema: ctx.video.topic, idioma: ctx.video.language }),
        ...(previous ? { "anterior.json": JSON.stringify(previous) } : {}),
      },
      schema: outlineSchema,
      tools: previous ? [] : ["WebSearch", "WebFetch"],
      effort: "low",
      maxTurns: previous ? 2 : 15,
      timeoutMs: 10 * 60_000,
    });
    if (!answer.ok) {
      if (answer.error.kind === "validation" && attempt < 2) {
        problems = answer.error.issues;
        continue;
      }
      return failedAi(answer.error, "El índice");
    }
    problems = checkOutline(answer.data);
    if (problems.length === 0) return { ok: true, data: answer.data, runId: answer.runId };
    previous = answer.data;
    await ctx.ai.reject(answer.runId, problems);
  }
  throw new OfficeFailure(`El índice no pasó los controles: ${problems.join(" | ")}`);
}

/** A long video (ADR 0034): the index, then one dossier per chapter, joined by the code. */
async function researchLong(ctx: OfficeContext): Promise<OfficeResult> {
  const { topic, language } = ctx.video;
  const outlineInput = { v: PROMPT_VERSION, topic, language };
  let outline = await loadCheckpoint(ctx, "outline", outlineInput, outlineSchema);
  if (!outline) {
    const made = await makeOutline(ctx);
    if (!("ok" in made)) return made;
    outline = made.data;
    await saveCheckpoint(ctx, "outline", outlineInput, outline);
  }
  ctx.log.info("outline ready", { chapters: outline.chapters.length });

  const parts: Research[] = [];
  for (const [i] of outline.chapters.entries()) {
    const name = `research-${i + 1}`;
    const input = { ...outlineInput, outline, chapter: i, before: parts };
    let part = await loadCheckpoint(ctx, name, input, researchSchema);
    if (!part) {
      const found = await investigate(ctx, CHAPTER_TASK(topic, language, outline, i, parts), {
        detail: `Capítulo ${i + 1} de ${outline.chapters.length}`,
        maxTurns: 30,
      });
      if (!("ok" in found)) return found;
      part = found.data;
      await saveCheckpoint(ctx, name, input, part);
    }
    parts.push(part);
  }
  const dossier = mergeDossiers(topic, outline, parts);
  const problems = checkDossier(dossier);
  if (problems.length)
    throw new OfficeFailure(`El dossier no pasó los controles: ${problems.join(" | ")}`);
  ctx.log.info("chapters researched", { facts: dossier.facts.length });
  return { kind: "done", documents: [{ kind: "dossier", data: dossier, origin: "office" }] };
}

export const research: Office = async (ctx) => {
  if (ctx.video.length === "long") return researchLong(ctx);
  const found = await investigate(ctx, SHORT_TASK(ctx.video.topic, ctx.video.language), {
    maxTurns: 40,
  });
  if (!("ok" in found)) return found;
  return {
    kind: "done",
    documents: [
      { kind: "dossier", data: found.data, origin: "office", generationRunId: found.runId },
    ],
  };
};

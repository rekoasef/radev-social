import { VIDEO_FORMS, type VideoForm } from "@radev/core";
import {
  type ChapterDraft,
  chapterCarriesContribution,
  chapterCharacters,
  chapterDossier,
  chapterDraftSchema,
  chapterRanges,
  checkChapter,
  checkDraft,
  compactDossier,
  type Dossier,
  type Draft,
  dossierSchema,
  draftSchema,
  joinChapters,
  LONG,
  LONG_SCRIPT_RULES,
  type Outline,
  PROMPT_VERSION,
  recentScriptsOrder,
  SCRIPT_RULES,
  type Script,
  sourcesSchema,
  tidyScript,
  usableDossier,
} from "@radev/video";
import {
  failedAi,
  type Office,
  type OfficeContext,
  OfficeFailure,
  type OfficeResult,
} from "../office";
import { loadCheckpoint, saveCheckpoint } from "./checkpoint";
import { readDocument } from "./util";

// Oficina 3, Guion (ADR 0032): la IA escribe solo con el dossier y dice qué se tiene que ver en cada
// escena; las imágenes las busca después la oficina de Imágenes. El código controla el texto (números
// del dossier, palabras de enganche, forma…) y le pide hasta 4 veces que corrija. Después de un
// rechazo del operador recibe su nota y el guion anterior.

const MAX_ATTEMPTS = 4;

export const script: Office = async (ctx) => {
  const dossier = await readDocument(ctx, "dossier", dossierSchema);
  // Without the facts their own page does not back (Fuentes, stage 4).
  const sources = sourcesSchema.safeParse(await ctx.document("sources"));
  const usable = usableDossier(dossier, sources.success ? sources.data : null);
  if (usable.dropped.length)
    ctx.log.info("facts left out: not on their page", { ids: usable.dropped });
  const { text, json } = compactDossier(usable.dossier, { excerpts: true });
  // After a rejection: the operator's note and the script he rejected.
  const rejected = ctx.video.rejectionNote
    ? (((await ctx.document("script")) ?? (await ctx.document("draft"))) as Script | null)
    : null;
  const rejection = ctx.video.rejectionNote && rejected ? ctx.video.rejectionNote : null;
  if (ctx.video.length === "long") {
    return scriptLong(ctx, usable.dossier, text, rejected, rejection);
  }

  // The form (ADR 0030): the operator's choice; a rewrite keeps the form of the rejected script;
  // otherwise any the latest videos did not use. A script from before the forms is a chronology.
  const fixed = ctx.video.form ?? (rejection ? (rejected?.form ?? "cronologia") : null);
  const avoid = fixed ? [] : await ctx.recentForms();
  const request = { fixed, avoid };
  const formOrder = formInstruction(fixed, avoid);

  // The operator's opinion (ADR 0031): kept on the video, so every rewrite carries it.
  const contribution = ctx.video.contribution;
  const opinionOrder = contribution
    ? ` Aporte del operador, para 1 o 2 escenas \`aporte\` (ver «Tu aporte»): «${contribution}»`
    : rejected?.scenes.some((s) => s.beat === "aporte")
      ? " El operador sacó su aporte: ninguna escena lleva `aporte`."
      : "";
  const orders = `${formOrder}${opinionOrder}`;
  // The channel's latest videos (ADR 0038): only in the first request, the fixes do not need it.
  const channelOrder = recentScriptsOrder(await ctx.recentVideos());

  let previous: Draft | Script | undefined = rejection ? (rejected ?? undefined) : undefined;
  let problems: string[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const first = attempt === 1;
    await ctx.progress({ attempt, attempts: MAX_ATTEMPTS, problems });
    const answer = await ctx.ai.run(ctx.video, {
      task: "video.script",
      guides: "script",
      prompt: first
        ? `Escribí el guion del video con \`dossier.json\`. Devolvé el objeto que pide el schema. ${orders}${
            rejection
              ? ` El operador rechazó el guion anterior (\`anterior.json\`) y pidió esto: «${rejection}». Reescribilo resolviendo eso y manteniendo lo que estaba bien.`
              : ""
          }${channelOrder}`
        : `El guion anterior (\`anterior.json\`) tiene estos errores. Devolvé el guion COMPLETO corregido, cambiando lo mínimo. ${orders}\n${problems.map((p) => `- ${p}`).join("\n")}`,
      files: {
        "CLAUDE.md": SCRIPT_RULES,
        "dossier.json": json,
        ...(previous ? { "anterior.json": JSON.stringify(previous) } : {}),
      },
      schema: draftSchema,
      effort: "low",
      maxTurns: 3,
      timeoutMs: 10 * 60_000,
    });
    if (!answer.ok) {
      if (answer.error.kind === "validation") {
        problems = answer.error.issues;
        continue;
      }
      return failedAi(answer.error, "El guion");
    }
    const draft: Draft = tidyScript<Draft>(answer.data);
    problems = checkDraft(draft, text, {
      form: request,
      contribution: Boolean(contribution),
    });
    if (problems.length === 0) {
      return {
        kind: "done",
        title: draft.title,
        documents: [
          { kind: "draft", data: draft, origin: "office", generationRunId: answer.runId },
        ],
      };
    }
    previous = draft;
    await ctx.ai.reject(answer.runId, problems);
    ctx.log.warn("script rejected by the checks", { attempt, problems: problems.length });
  }
  throw new OfficeFailure(
    `El guion no pasó los controles en ${MAX_ATTEMPTS} intentos: ${problems.slice(0, 5).join(" | ")}`,
  );
};

/** What the AI is told about the form of this video. */
function formInstruction(fixed: VideoForm | null, avoid: VideoForm[]): string {
  if (fixed) return `La forma de contar de este video es \`${fixed}\`.`;
  const free = VIDEO_FORMS.filter((f) => !avoid.includes(f)).map((f) => `\`${f}\``);
  return `Elegí la forma de contar que mejor aguante el dossier, entre: ${free.join(", ")}.`;
}

/** Who the scriptwriter of a chapter is told it is, and what its question is. */
function chapterIndex(outline: Outline, index: number) {
  return {
    preguntaDelVideo: outline.question,
    capitulos: outline.chapters.map((c, i) => ({
      capitulo: i + 1,
      titulo: c.title,
      pregunta: c.question,
      ...(i === index ? { esElTuyo: true } : {}),
    })),
  };
}

/**
 * A long video (ADR 0034): one chapter at a time, each with its facts, the index and what the
 * chapters before it say. Each chapter that passes its checks is kept: a cut goes on from there.
 */
async function scriptLong(
  ctx: OfficeContext,
  dossier: Dossier,
  text: string,
  rejected: Script | Draft | null,
  rejection: string | null,
): Promise<OfficeResult> {
  const outline = dossier.outline;
  if (!outline || !dossier.chapters?.length) {
    throw new OfficeFailure(
      "El dossier de este video largo no tiene índice: rehacé la investigación.",
      false,
    );
  }
  const count = outline.chapters.length;
  const contribution = ctx.video.contribution;
  // The rejected script, chapter by chapter, for a rewrite to keep what was good.
  const before = rejected?.chapters
    ? chapterRanges(rejected.chapters, rejected.scenes.length).map(({ from, to }) =>
        rejected.scenes.slice(from, to),
      )
    : [];

  const written: { title: string; question: string; draft: ChapterDraft }[] = [];
  for (const [index, chapter] of outline.chapters.entries()) {
    const carries = Boolean(contribution) && chapterCarriesContribution(index, count);
    const size = chapterCharacters(count);
    const files = {
      "CLAUDE.md": LONG_SCRIPT_RULES,
      "indice.json": JSON.stringify(chapterIndex(outline, index)),
      "dossier.json": compactDossier(chapterDossier(dossier, index), { excerpts: true }).json,
      ...(written.length
        ? {
            "anteriores.json": JSON.stringify(
              written.map((c, i) => ({
                capitulo: i + 1,
                pregunta: c.question,
                narracion: c.draft.scenes.map((s) => s.narration),
              })),
            ),
          }
        : {}),
    };
    const orders = [
      `Escribí el capítulo ${index + 1} de ${count}: «${chapter.title}», que contesta «${chapter.question}».`,
      `La narración del capítulo suma de ${size.min} a ${size.max} caracteres, en ${LONG.chapterScenes.min} a ${LONG.chapterScenes.max} escenas.`,
      carries
        ? `Este capítulo lleva el aporte del operador en UNA escena \`aporte\` (ver «Tu aporte»): «${contribution}»`
        : "Este capítulo no lleva aporte del operador.",
      index === count - 1
        ? "Es el último capítulo: cierra el video con una pregunta al espectador."
        : "No es el último capítulo: no le hagas preguntas al espectador al final.",
    ].join(" ");
    const previous = before[index];
    const name = `script-${index + 1}`;
    const input = { v: PROMPT_VERSION, files, orders, rejection, previous: previous ?? null };
    let draft = await loadCheckpoint(ctx, name, input, chapterDraftSchema);
    if (!draft) {
      const made = await writeChapter(ctx, {
        files,
        orders,
        rejection,
        previous,
        check: (c) =>
          checkChapter(c, text, { index, chapters: count, contribution: Boolean(contribution) }),
        label: `Capítulo ${index + 1} de ${count}`,
      });
      if (!("scenes" in made)) return made;
      draft = made;
      await saveCheckpoint(ctx, name, input, draft);
    }
    written.push({ title: chapter.title, question: chapter.question, draft });
  }

  const draft = joinChapters(
    { title: outline.title, question: outline.question, takeaway: outline.takeaway },
    written,
  );
  // Each chapter passed its own checks; the whole is checked too (a bug, if it fails).
  const problems = checkDraft(draft, text, { contribution: Boolean(contribution) });
  if (problems.length) {
    throw new OfficeFailure(
      `El guion largo no pasó los controles: ${problems.slice(0, 5).join(" | ")}`,
      false,
    );
  }
  ctx.log.info("long script written", { chapters: count, scenes: draft.scenes.length });
  return {
    kind: "done",
    title: draft.title,
    documents: [{ kind: "draft", data: draft, origin: "office" }],
  };
}

/** One chapter, with up to 4 tries to pass its checks. */
async function writeChapter(
  ctx: OfficeContext,
  o: {
    files: Record<string, string>;
    orders: string;
    rejection: string | null;
    previous: unknown;
    check(c: ChapterDraft): string[];
    label: string;
  },
): Promise<ChapterDraft | OfficeResult> {
  let previous = o.previous;
  let problems: string[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const first = attempt === 1;
    await ctx.progress({ attempt, attempts: MAX_ATTEMPTS, problems, detail: o.label });
    const answer = await ctx.ai.run(ctx.video, {
      task: "video.script",
      guides: "script",
      prompt: first
        ? `${o.orders} Devolvé el objeto que pide el schema.${
            o.rejection && previous
              ? ` El operador rechazó el guion anterior (este capítulo está en \`anterior.json\`) y pidió esto: «${o.rejection}». Reescribilo resolviendo eso, si le toca a este capítulo, y manteniendo lo que estaba bien.`
              : ""
          }`
        : `El capítulo anterior (\`anterior.json\`) tiene estos errores. Devolvé el capítulo COMPLETO corregido, cambiando lo mínimo. ${o.orders}\n${problems.map((p) => `- ${p}`).join("\n")}`,
      files: { ...o.files, ...(previous ? { "anterior.json": JSON.stringify(previous) } : {}) },
      schema: chapterDraftSchema,
      effort: "low",
      maxTurns: 3,
      timeoutMs: 10 * 60_000,
    });
    if (!answer.ok) {
      if (answer.error.kind === "validation") {
        problems = answer.error.issues;
        continue;
      }
      return failedAi(answer.error, `El guion (${o.label.toLowerCase()})`);
    }
    const chapter = tidyScript<ChapterDraft>(answer.data);
    problems = o.check(chapter);
    if (problems.length === 0) return chapter;
    previous = chapter;
    await ctx.ai.reject(answer.runId, problems);
    ctx.log.warn("chapter rejected by the checks", {
      chapter: o.label,
      attempt,
      problems: problems.length,
    });
  }
  throw new OfficeFailure(
    `${o.label}: el guion no pasó los controles en ${MAX_ATTEMPTS} intentos: ${problems.slice(0, 5).join(" | ")}`,
  );
}

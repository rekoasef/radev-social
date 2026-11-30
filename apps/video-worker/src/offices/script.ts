import { VIDEO_FORMS, type VideoForm } from "@radev/core";
import {
  checkDraft,
  compactDossier,
  type Draft,
  dossierSchema,
  draftSchema,
  SCRIPT_RULES,
  type Script,
  sourcesSchema,
  tidyScript,
  usableDossier,
} from "@radev/video";
import { failedAi, type Office, OfficeFailure } from "../office";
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

  let previous: Draft | Script | undefined = rejection ? (rejected ?? undefined) : undefined;
  let problems: string[] = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const first = attempt === 1;
    await ctx.progress({ attempt, attempts: MAX_ATTEMPTS, problems });
    const answer = await ctx.ai.run(ctx.video, {
      task: "video.script",
      prompt: first
        ? `Escribí el guion del video con \`dossier.json\`. Devolvé el objeto que pide el schema. ${orders}${
            rejection
              ? ` El operador rechazó el guion anterior (\`anterior.json\`) y pidió esto: «${rejection}». Reescribilo resolviendo eso y manteniendo lo que estaba bien.`
              : ""
          }`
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

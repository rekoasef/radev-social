import type { TaskImage } from "@radev/ai";
import {
  applyAssignment,
  assignmentSchema,
  buildScenePools,
  CHAPTER_IMAGES,
  type CommonsClient,
  type CommonsHit,
  candidateFromHit,
  chapterRanges,
  checkImages,
  checkScript,
  compactDossier,
  curatedHits,
  curationView,
  type Dossier,
  type Draft,
  dossierArticles,
  dossierSchema,
  draftDocSchema,
  dropNameCards,
  IMAGE_ASSIGN_RULES,
  IMAGE_CURATOR_RULES,
  type ImageCandidate,
  imageCurationSchema,
  imageId,
  imagesDocSchema,
  PROMPT_VERSION,
  type Script,
  scriptSceneSchema,
  smallImagePath,
  sourcesSchema,
  thumbExtension,
  usableDossier,
} from "@radev/video";
import { z } from "zod";
import {
  failedAi,
  type Office,
  type OfficeContext,
  OfficeFailure,
  type OfficeResult,
} from "../office";
import { loadCheckpoint, saveCheckpoint } from "./checkpoint";
import { readDocument } from "./util";

// Oficina 4, Imágenes (ADR 0032): con el guion ya escrito, el código busca en Wikimedia Commons lo
// que cada escena tiene que mostrar (más las imágenes de los artículos de Wikipedia del caso), la
// IA elige por texto cuáles bajar y después, mirándolas, cuál va en cada escena y con qué encuadre.
// Deja la hoja de imágenes y el guion completo. Bajar es idempotente: lo que ya está en disco y
// salió de la misma dirección no se vuelve a pedir.

/** How many new pictures are downloaded: the AI looks at every candidate, and more costs tokens. */
const MAX_DOWNLOADS = 48;
/** A chapter of a long video has up to 18 scenes; the chapters after it get what it did not use. */
const CHAPTER_DOWNLOADS = 36;
/** How many candidates the AI looks at (this selection first, then the ones from before). */
const MAX_LOOKED_AT = 60;
const MAX_ATTEMPTS = 3;

export type ImagesDeps = {
  commons: Pick<CommonsClient, "searchFiles" | "searchCategoryFiles" | "articleFiles" | "download">;
  /** A 640 px JPEG copy (ffmpeg). */
  shrink(bytes: Uint8Array): Promise<Uint8Array>;
  sizeOf(bytes: Uint8Array): { width: number; height: number } | undefined;
};

export const createImagesOffice =
  (deps: ImagesDeps): Office =>
  async (ctx) => {
    const draft = await readDocument(ctx, "draft", draftDocSchema);
    const dossier = await readDocument(ctx, "dossier", dossierSchema);
    const sources = sourcesSchema.safeParse(await ctx.document("sources"));
    const { text } = compactDossier(
      usableDossier(dossier, sources.success ? sources.data : null).dossier,
      { excerpts: true },
    );
    // Pictures already on the sheet keep their id (the operator's own, an earlier run's).
    const before = imagesDocSchema.safeParse(await ctx.document("images"));
    const previous = before.success ? before.data.candidates : [];
    if (draft.chapters) return imagesLong(ctx, deps, draft, dossier, text, previous);

    const articles = dossierArticles(dossier.facts.map((f) => f.url));
    const found = await findImages(ctx, deps, draft.scenes, articles, previous, MAX_DOWNLOADS);
    if ("kind" in found) return found;
    const rest = previous.filter((p) => !found.selected.some((c) => c.id === p.id));
    const candidates = [...found.selected, ...rest];
    ctx.log.info("images ready", { candidates: candidates.length });

    const looked = candidates.slice(0, MAX_LOOKED_AT);
    const assigned = await assign(ctx, draft, looked, (s) => checkScript(s, looked, text));
    if ("kind" in assigned) return assigned;
    const { script: clean, dropped } = dropNameCards(assigned.script, candidates);
    if (dropped.length) ctx.log.warn("name cards the image does not back", { dropped });

    return {
      kind: "done",
      title: clean.title,
      documents: [
        { kind: "images", data: { candidates }, origin: "office", generationRunId: found.runId },
        { kind: "script", data: clean, origin: "office", generationRunId: assigned.runId },
      ],
    };
  };

/**
 * Searches Commons for what each scene shows (and the case's Wikipedia articles), the AI chooses
 * by text what to download, and the code downloads it. `previous`: pictures already on the sheet.
 */
async function findImages(
  ctx: OfficeContext,
  deps: ImagesDeps,
  scenes: Draft["scenes"],
  articles: string[],
  previous: ImageCandidate[],
  maxDownloads: number,
  label?: string,
): Promise<{ selected: ImageCandidate[]; runId?: string } | OfficeResult> {
  const where = label ? `${label}: ` : "";
  await ctx.progress({ detail: `${where}Buscando lo que pide cada escena` });
  const { pool, byScene } = await buildScenePools(
    deps.commons,
    { sceneQueries: scenes.map((s) => s.shot.queries), articles },
    (m) => ctx.log.info(m),
  );
  ctx.log.info("pool built", { results: pool.length, chapter: label });
  if (pool.length === 0 && previous.length === 0) {
    throw new OfficeFailure("Commons no devolvió ninguna imagen para este guion.");
  }

  // The article's images are of the case: always in, first. The rest is what the curator chose.
  let chosen: CommonsHit[] = pool.filter((h) => h.article);
  let runId: string | undefined;
  if (pool.length > chosen.length) {
    const curation = await ctx.ai.run(ctx.video, {
      task: "video.images",
      guides: "images",
      prompt:
        "Elegí las imágenes para bajar con `escenas.json` y `resultados.json`. Devolvé los `n` elegidos.",
      files: {
        "CLAUDE.md": IMAGE_CURATOR_RULES,
        "escenas.json": JSON.stringify(
          scenes.map((s, i) => ({
            scene: i + 1,
            narration: s.narration,
            shot: s.shot.what,
            results: byScene[i],
          })),
        ),
        "resultados.json": JSON.stringify(curationView(pool)),
      },
      schema: imageCurationSchema,
      effort: "low",
      maxTurns: 2,
      timeoutMs: 5 * 60_000,
    });
    if (!curation.ok) return failedAi(curation.error, "La curaduría de imágenes");
    runId = curation.runId;
    chosen = [...chosen, ...curatedHits(pool, curation.data.keep).filter((h) => !h.article)];
  }

  await ctx.progress({ detail: `${where}Bajando las imágenes` });
  const selected = await download(ctx, deps, chosen.slice(0, maxDownloads), previous);
  return { selected, runId };
}

/** What a chapter of a long video leaves: the pictures it found and its scenes with their images. */
const chapterImagesSchema = z.object({
  candidates: imagesDocSchema.shape.candidates,
  scenes: z.array(scriptSceneSchema),
});

/** New pictures go after the ones already on the sheet; a known id is not repeated. */
const addCandidates = (all: ImageCandidate[], more: readonly ImageCandidate[]) => [
  ...all,
  ...more.filter((c) => !all.some((x) => x.id === c.id)),
];

/**
 * A long video (ADR 0034): chapter by chapter. Each chapter is offered the pictures it found plus
 * the ones earlier chapters found and did not use, never one already used: no picture is repeated
 * in the whole video. Each finished chapter is kept (a cut goes on from there).
 */
async function imagesLong(
  ctx: OfficeContext,
  deps: ImagesDeps,
  draft: Draft,
  dossier: Dossier,
  text: string,
  previous: ImageCandidate[],
): Promise<OfficeResult> {
  const chapters = draft.chapters ?? [];
  let all = [...previous];
  const scenes: Script["scenes"] = [];
  const used = new Set<string>();
  const searchedArticles = new Set<string>();
  for (const [c, range] of chapterRanges(chapters, draft.scenes.length).entries()) {
    const label = `Capítulo ${c + 1} de ${chapters.length}`;
    const part: Draft = {
      ...draft,
      chapters: undefined,
      scenes: draft.scenes.slice(range.from, range.to),
    };
    const name = `images-${c + 1}`;
    const input = {
      v: PROMPT_VERSION,
      scenes: part.scenes,
      used: [...used],
      note: ctx.video.rejectionNote,
    };
    let kept = await loadCheckpoint(ctx, name, input, chapterImagesSchema);
    if (!kept) {
      // The Wikipedia articles of this chapter's facts that no chapter before searched.
      const facts = new Set(dossier.chapters?.[c]?.facts ?? []);
      const articles = dossierArticles(
        dossier.facts.filter((f) => facts.has(f.id)).map((f) => f.url),
      ).filter((a) => !searchedArticles.has(a));
      const found = await findImages(
        ctx,
        deps,
        part.scenes,
        articles,
        all,
        CHAPTER_DOWNLOADS,
        label,
      );
      if ("kind" in found) return found;
      all = addCandidates(all, found.selected);
      const offered = addCandidates(found.selected, all)
        .filter((x) => !used.has(x.id))
        .slice(0, MAX_LOOKED_AT);
      const distinct = Math.min(CHAPTER_IMAGES, offered.length);
      const assigned = await assign(
        ctx,
        part,
        offered,
        (s) => checkImages(s.scenes, offered, { distinct }),
        label,
      );
      if ("kind" in assigned) return assigned;
      kept = { candidates: found.selected, scenes: assigned.script.scenes };
      await saveCheckpoint(ctx, name, input, kept);
      for (const a of articles) searchedArticles.add(a);
    }
    all = addCandidates(all, kept.candidates);
    scenes.push(...kept.scenes);
    for (const s of kept.scenes) used.add(s.image);
  }

  const { script: clean, dropped } = dropNameCards({ ...draft, scenes }, all);
  if (dropped.length) ctx.log.warn("name cards the image does not back", { dropped });
  // Each chapter passed its own checks; the whole is checked too (a bug, if it fails).
  const problems = checkScript(clean, all, text, { repeats: "free" });
  if (problems.length) {
    throw new OfficeFailure(
      `Las imágenes del video largo no pasaron los controles: ${problems.slice(0, 5).join(" | ")}`,
      false,
    );
  }
  ctx.log.info("images ready", { candidates: all.length, chapters: chapters.length });
  return {
    kind: "done",
    title: clean.title,
    documents: [
      { kind: "images", data: { candidates: all }, origin: "office" },
      { kind: "script", data: clean, origin: "office" },
    ],
  };
}

/** Downloads the chosen pictures, with their small copies. */
async function download(
  ctx: OfficeContext,
  deps: ImagesDeps,
  hits: CommonsHit[],
  previous: ImageCandidate[],
): Promise<ImageCandidate[]> {
  let last = Math.max(0, ...previous.map((c) => Number(c.id.slice(1))));
  const candidates: ImageCandidate[] = [];
  for (const hit of hits) {
    const known = previous.find((c) => c.page === hit.page);
    const id = known?.id ?? imageId(++last);
    const file = known?.file ?? `images/${id}.${thumbExtension(hit.thumb)}`;
    // A file left on disk is reused only if it came from the same address.
    const source = new TextEncoder().encode(hit.thumb);
    const sourceFile = `${file}.source`;
    const saved = await ctx.files.read(sourceFile);
    const same = saved !== undefined && Buffer.from(saved).equals(source);
    let bytes = same ? await ctx.files.read(file) : undefined;
    const reused = bytes !== undefined;
    if (!bytes) {
      bytes = await deps.commons.download(hit.thumb);
      await ctx.files.write(file, bytes);
    }
    if (!reused || !(await ctx.files.read(smallImagePath(id)))) {
      await ctx.files.write(smallImagePath(id), await deps.shrink(bytes));
    }
    // Last: if the run is cut before this, the next one downloads the picture again.
    if (!reused) await ctx.files.write(sourceFile, source);
    candidates.push(candidateFromHit(hit, id, file, deps.sizeOf(bytes)));
  }
  return candidates;
}

/** The AI looks at the pictures and puts one on each scene; the code checks it. */
async function assign(
  ctx: OfficeContext,
  draft: Draft,
  candidates: ImageCandidate[],
  check: (script: Script) => string[],
  label?: string,
) {
  const images: TaskImage[] = [];
  for (const c of candidates) {
    const data = await ctx.files.read(smallImagePath(c.id));
    if (data) {
      images.push({
        id: c.id,
        note: `${c.title} (${c.date || "s/f"}), ${c.width}x${c.height}`,
        mime: "image/jpeg",
        data,
      });
    }
  }
  const files = {
    "CLAUDE.md": IMAGE_ASSIGN_RULES,
    "escenas.json": JSON.stringify(
      draft.scenes.map((s, i) => ({
        scene: i + 1,
        narration: s.narration,
        shot: s.shot.what,
        graphics: s.graphics,
      })),
    ),
    "candidatas.json": JSON.stringify(
      candidates.map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        date: c.date,
        size: `${c.width}x${c.height}`,
        ...(c.article ? { delCaso: true } : {}),
      })),
    ),
  };
  const note = ctx.video.rejectionNote
    ? ` El operador había rechazado la versión anterior y pidió esto: «${ctx.video.rejectionNote}».`
    : "";

  let problems: string[] = [];
  let previous: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await ctx.progress({
      detail: `${label ? `${label}: ` : ""}Eligiendo la imagen de cada escena`,
      attempt,
      attempts: MAX_ATTEMPTS,
      problems,
    });
    const answer = await ctx.ai.run(ctx.video, {
      task: "video.images",
      guides: "images",
      prompt: problems.length
        ? `Lo anterior (\`anterior.json\`) tiene estos errores; devolvé todas las escenas corregidas, cambiando lo mínimo:\n${problems.map((p) => `- ${p}`).join("\n")}`
        : `Elegí la imagen y el encuadre de cada escena de \`escenas.json\`.${note}`,
      files: { ...files, ...(previous ? { "anterior.json": JSON.stringify(previous) } : {}) },
      // Every time: choosing another picture needs seeing them.
      images,
      schema: assignmentSchema,
      effort: "low",
      maxTurns: 3,
      timeoutMs: 10 * 60_000,
    });
    if (!answer.ok) {
      if (answer.error.kind === "validation") {
        problems = answer.error.issues;
        continue;
      }
      return failedAi(answer.error, "La elección de imágenes");
    }
    previous = answer.data;
    const applied = applyAssignment(draft, answer.data);
    problems = applied.ok ? check(applied.script) : applied.problems;
    if (applied.ok && problems.length === 0) {
      return { script: applied.script satisfies Script, runId: answer.runId };
    }
    await ctx.ai.reject(answer.runId, problems);
    ctx.log.warn("images rejected by the checks", { attempt, problems: problems.length });
  }
  throw new OfficeFailure(
    `${label ? `${label}: ` : ""}Las imágenes no pasaron los controles en ${MAX_ATTEMPTS} intentos: ${problems.slice(0, 5).join(" | ")}`,
  );
}

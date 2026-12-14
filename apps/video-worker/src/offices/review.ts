import type { TaskImage } from "@radev/ai";
import { formatsFor } from "@radev/core";
import {
  applyFixes,
  chapterDossier,
  chapterRanges,
  compactDossier,
  type Dossier,
  dossierSchema,
  dropNameCards,
  type Fix,
  FRAME_RULES,
  type ImageCandidate,
  imagesDocSchema,
  PROMPT_VERSION,
  REVIEW_RULES,
  type RejectedFix,
  reviewSchema,
  reviewView,
  type Script,
  scriptSchema,
  smallImagePath,
  sourcesSchema,
  usableDossier,
} from "@radev/video";
import { drawFrames } from "../frames";
import { failedAi, type Office, type OfficeContext, type OfficeResult } from "../office";
import type { VideoRenderer } from "../remotion";
import { loadCheckpoint, saveCheckpoint } from "./checkpoint";
import { readDocument } from "./util";

// Oficina 5, Verificación de hechos. Dos miradas:
// 1. Una IA revisa el guion contra el dossier (texto, y las imágenes enteras).
// 2. El código dibuja el cuadro de cada escena como va a salir (recorte, carteles, pie) y una IA los
//    mira: lo que la primera no puede ver (docs/VIDEO-CALIDAD.md). Corrige imagen, pie, encuadre o
//    gráficos, nunca la narración.
// El código aplica solo las correcciones que no rompen ninguna regla; si cambia algo, el guion
// corregido es una versión nueva (la anterior queda guardada).

export type ReviewDeps = { renderer: Pick<VideoRenderer, "renderStills"> };

/** How the second look went, for the desk. */
export type FrameCheck =
  | { status: "done"; frames: number; applied: number }
  | { status: "skipped"; reason: string };

export const createReviewOffice =
  (deps: ReviewDeps): Office =>
  async (ctx) => {
    const dossier = await readDocument(ctx, "dossier", dossierSchema);
    const script = await readDocument(ctx, "script", scriptSchema);
    const { candidates } = await readDocument(ctx, "images", imagesDocSchema);
    const sources = sourcesSchema.safeParse(await ctx.document("sources"));
    const usable = usableDossier(dossier, sources.success ? sources.data : null).dossier;
    const { text, json } = compactDossier(usable, { excerpts: true });
    if (script.chapters) return reviewLong(ctx, deps, usable, script, candidates, text);

    await ctx.progress({ detail: "Verificando los hechos" });
    const answer = await checkFacts(ctx, script, candidates, json);
    if (!answer.ok) return failedAi(answer.error, "La verificación de hechos");

    const result = applyFixes(script, answer.data.fixes, candidates, text);
    // A correction can change an image: its name cards have to hold up too.
    const checked = dropNameCards(result.script, candidates);
    if (checked.dropped.length)
      ctx.log.warn("name cards the image does not back", { dropped: checked.dropped });

    const second = await lookAtFrames(ctx, deps, checked.script, candidates, text);
    if ("kind" in second) return second;
    ctx.log.info("facts checked", {
      proposed: answer.data.fixes.length,
      applied: result.applied.length,
      rejected: result.rejected.length,
      frames: second.check,
    });
    return reviewResult(
      second.script,
      [...result.applied, ...second.applied],
      [...result.rejected, ...second.rejected],
      second.check,
      checked.dropped.length > 0,
      answer.runId,
    );
  };

/** The first look: an AI checks the script (or some of its scenes) against the dossier. */
async function checkFacts(
  ctx: OfficeContext,
  script: Script,
  candidates: ImageCandidate[],
  dossierJson: string,
  offset = 0,
) {
  const images: TaskImage[] = [];
  for (const id of new Set(script.scenes.map((s) => s.image))) {
    const c = candidates.find((x) => x.id === id);
    const data = c ? await ctx.files.read(smallImagePath(id)) : undefined;
    if (c && data)
      images.push({ id, note: `${c.title} (${c.width}x${c.height})`, mime: "image/jpeg", data });
  }
  const view = reviewView(script, candidates);
  return ctx.ai.run(ctx.video, {
    task: "video.review",
    prompt: "Verificá `guion.json` contra `dossier.json` y devolvé las correcciones.",
    files: {
      "CLAUDE.md": REVIEW_RULES,
      "dossier.json": dossierJson,
      "guion.json": JSON.stringify({
        ...view,
        scenes: view.scenes.map((s) => ({ ...s, scene: s.scene + offset })),
      }),
      "candidatas.json": JSON.stringify(
        candidates.map((c) => ({
          id: c.id,
          title: c.title,
          // whole: who is who in a photo is often at the end
          description: c.description,
          date: c.date,
        })),
      ),
    },
    images,
    schema: reviewSchema,
    effort: "medium",
    maxTurns: 5,
    timeoutMs: 8 * 60_000,
  });
}

/** The `review` document, and the script again when anything changed (a new version). */
function reviewResult(
  final: Script,
  applied: Fix[],
  rejected: RejectedFix[],
  frames: FrameCheck,
  droppedCards: boolean,
  runId?: string,
): OfficeResult {
  const documents: Extract<OfficeResult, { kind: "done" }>["documents"] = [
    {
      kind: "review",
      data: { applied, rejected, frames },
      origin: "office",
      generationRunId: runId,
    },
  ];
  if (applied.length > 0 || droppedCards) {
    documents.push({ kind: "script", data: final, origin: "office", generationRunId: runId });
  }
  return { kind: "done", documents, title: final.title };
}

/**
 * A long video (ADR 0034): both looks chapter by chapter. The first one sees the facts of its
 * chapter; the second one, its frames (only 16:9). What each AI answered is kept per chapter.
 */
async function reviewLong(
  ctx: OfficeContext,
  deps: ReviewDeps,
  dossier: Dossier,
  script: Script,
  candidates: ImageCandidate[],
  text: string,
): Promise<OfficeResult> {
  const ranges = chapterRanges(script.chapters ?? [], script.scenes.length);
  const label = (c: number) => `Capítulo ${c + 1} de ${ranges.length}`;
  const fixes: Fix[] = [];
  for (const [c, range] of ranges.entries()) {
    const part = {
      ...script,
      chapters: undefined,
      scenes: script.scenes.slice(range.from, range.to),
    };
    const dossierJson = compactDossier(chapterDossier(dossier, c), { excerpts: true }).json;
    const name = `review-${c + 1}`;
    const input = { v: PROMPT_VERSION, scenes: part.scenes, dossierJson, from: range.from };
    let kept = await loadCheckpoint(ctx, name, input, reviewSchema);
    if (!kept) {
      await ctx.progress({ detail: `${label(c)}: verificando los hechos` });
      const answer = await checkFacts(ctx, part, candidates, dossierJson, range.from);
      if (!answer.ok) return failedAi(answer.error, "La verificación de hechos");
      kept = answer.data;
      await saveCheckpoint(ctx, name, input, kept);
    }
    fixes.push(...kept.fixes);
  }
  const first = applyFixes(script, fixes, candidates, text);
  const checked = dropNameCards(first.script, candidates);
  if (checked.dropped.length)
    ctx.log.warn("name cards the image does not back", { dropped: checked.dropped });

  let current = checked.script;
  const applied = [...first.applied];
  const rejected = [...first.rejected];
  let frames = 0;
  let framesApplied = 0;
  const skipped: string[] = [];
  for (const [c, range] of ranges.entries()) {
    const second = await lookAtFrames(ctx, deps, current, candidates, text, {
      range,
      label: label(c),
      checkpoint: `frames-${c + 1}`,
    });
    if ("kind" in second) return second;
    current = second.script;
    applied.push(...second.applied);
    rejected.push(...second.rejected);
    if (second.check.status === "done") {
      frames += second.check.frames;
      framesApplied += second.check.applied;
    } else skipped.push(`${label(c)}: ${second.check.reason}`);
  }
  const check: FrameCheck = skipped.length
    ? { status: "skipped", reason: skipped.join(" · ") }
    : { status: "done", frames, applied: framesApplied };
  ctx.log.info("facts checked", {
    proposed: fixes.length,
    applied: applied.length,
    rejected: rejected.length,
    frames: check,
  });
  return reviewResult(current, applied, rejected, check, checked.dropped.length > 0);
}

type SecondLook = {
  script: Script;
  applied: Fix[];
  rejected: RejectedFix[];
  check: FrameCheck;
};

/** The frames, the AI that looks at them, and the frames again for what it changed. */
export async function lookAtFrames(
  ctx: OfficeContext,
  deps: ReviewDeps,
  script: Script,
  candidates: ImageCandidate[],
  dossierText: string,
  opts: {
    /** Only these scenes (a chapter of a long video); the fixes apply to the whole script. */
    range?: { from: number; to: number };
    label?: string;
    /** Keeps what the AI answered under `long/<checkpoint>.json` (ADR 0034). */
    checkpoint?: string;
  } = {},
): Promise<SecondLook | OfficeResult> {
  const skipped = (reason: string): SecondLook => {
    ctx.log.warn("frames not checked", { reason });
    return { script, applied: [], rejected: [], check: { status: "skipped", reason } };
  };
  const framesDeps = {
    renderer: deps.renderer,
    exists: async (path: string) => (await ctx.files.read(path)) !== undefined,
    mediaDir: ctx.mediaDir,
  };
  const formats = formatsFor(ctx.video);
  const from = opts.range?.from ?? 0;
  const part: Script = opts.range
    ? { ...script, chapters: undefined, scenes: script.scenes.slice(from, opts.range.to) }
    : script;
  const where = opts.label ? `${opts.label}: ` : "";

  await ctx.progress({ detail: `${where}Dibujando los cuadros` });
  let frames: Awaited<ReturnType<typeof drawFrames>>["frames"];
  try {
    frames = (await drawFrames(framesDeps, part, candidates, formats, ctx.video.style)).frames;
  } catch (error) {
    return skipped(`No se pudieron dibujar los cuadros: ${String(error).slice(0, 200)}`);
  }

  const images: TaskImage[] = [];
  for (const frame of frames) {
    const n = String(frame.scene).padStart(2, "0");
    for (const [format, label] of [
      ["9x16", "Short (vertical)"],
      ["16x9", "video normal (horizontal)"],
    ] as const) {
      const file = frame.files[format];
      const data = file ? await ctx.files.read(file) : undefined;
      if (data) {
        images.push({
          id: `e${n}-${format}`,
          note: `Escena ${frame.scene}, ${label}`,
          mime: "image/jpeg",
          data,
        });
      }
    }
  }
  if (images.length === 0) return skipped("No quedó ningún cuadro dibujado.");

  const view = part.scenes.map((s, i) => {
    const c = candidates.find((x) => x.id === s.image);
    return {
      scene: i + 1,
      narration: s.narration,
      image: c && { id: c.id, title: c.title, description: c.description, date: c.date },
      exact: s.exact,
      caption: s.caption,
      whole: s.whole,
      graphics: s.graphics,
    };
  });
  const input = opts.checkpoint ? { v: PROMPT_VERSION, view, formats } : null;
  let review =
    input && opts.checkpoint
      ? await loadCheckpoint(ctx, opts.checkpoint, input, reviewSchema)
      : undefined;
  if (!review) {
    await ctx.progress({ detail: `${where}Mirando los cuadros` });
    const answer = await ctx.ai.run(ctx.video, {
      task: "video.review",
      prompt:
        formats.length > 1
          ? "Mirá el cuadro de cada escena, en los dos formatos, con `escenas.json` y `candidatas.json`, y devolvé las correcciones."
          : formats[0] === "16x9"
            ? "Mirá el cuadro de cada escena con `escenas.json` y `candidatas.json`, y devolvé las correcciones. Este video sale solo en horizontal: no hay Short, así que `whole` no cambia nada."
            : "Mirá el cuadro de cada escena con `escenas.json` y `candidatas.json`, y devolvé las correcciones. Este video sale solo como Short (vertical).",
      files: {
        "CLAUDE.md": FRAME_RULES,
        "escenas.json": JSON.stringify(view),
        "candidatas.json": JSON.stringify(
          candidates.map((c) => ({
            id: c.id,
            title: c.title,
            description: c.description,
            date: c.date,
            size: `${c.width}x${c.height}`,
          })),
        ),
      },
      images,
      schema: reviewSchema,
      effort: "medium",
      maxTurns: 3,
      timeoutMs: 8 * 60_000,
    });
    if (!answer.ok) {
      // Claude's limit pauses the video as always; any other trouble leaves the frames unchecked
      // (the operator still sees them on the desk).
      if (answer.error.kind === "rate_limited")
        return failedAi(answer.error, "La revisión de cuadros");
      return skipped(`La revisión de los cuadros falló: ${answer.error.message.slice(0, 200)}`);
    }
    review = answer.data;
    if (input && opts.checkpoint) await saveCheckpoint(ctx, opts.checkpoint, input, review);
  }

  // Never the narration: it would cost the voice and is the first look's job.
  const fixes = review.fixes.map(({ narration: _, cita: __, ...fix }) => ({
    ...fix,
    scene: fix.scene + from,
    problem: `Cuadro: ${fix.problem}`,
  }));
  const result = applyFixes(script, fixes, candidates, dossierText);
  const { script: fixed } = dropNameCards(result.script, candidates);
  if (result.applied.length > 0) {
    // the desk shows the frames of the script it gets
    const changed = opts.range
      ? { ...fixed, chapters: undefined, scenes: fixed.scenes.slice(from, opts.range.to) }
      : fixed;
    await drawFrames(framesDeps, changed, candidates, formats, ctx.video.style).catch((error) =>
      ctx.log.warn("changed frames not drawn", { error: String(error) }),
    );
  }
  return {
    script: fixed,
    applied: result.applied,
    rejected: result.rejected,
    check: { status: "done", frames: images.length, applied: result.applied.length },
  };
}

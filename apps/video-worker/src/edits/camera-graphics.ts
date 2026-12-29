import type { TaskImage } from "@radev/ai";
import type { Edit, EditAsset } from "@radev/db";
import {
  type CameraGraphicSpan,
  type CameraPlanDoc,
  checkGraphic,
  cutPieces,
  EDIT_FPS,
  type EditTranscriptDoc,
  fitGraphics,
  GRAPHIC_PROMPT,
  GRAPHIC_RULES,
  type GraphicDesign,
  graphicCorrection,
  graphicDesignSchema,
  graphicLookPrompt,
  graphicLookSchema,
  graphicMoment,
  graphicSpan,
  graphicTextWidth,
  keptWord,
  recordingParts,
  spelledWord,
  timeElements,
  wordFrame,
} from "@radev/video";
import type { GraphicStillProps } from "@radev/video/render";
import type { EditAi } from "../ai";
import type { Logger } from "../logger";

// The graphics of a cut on camera (ADR 0053, D5): the cut says when one is needed and what it
// explains; here the AI draws it, the code measures it, and the AI looks at it drawn and corrects it
// once. One that does not come out leaves its moment without a graphic: the video goes on.

export type GraphicDeps = {
  ai: EditAi;
  absolute(relativePath: string): string;
  frameAt(absolutePath: string, second: number): Promise<Uint8Array>;
  /** The brand's accent and type, or null. */
  brandStyle(brandId: string): Promise<Pick<GraphicStillProps, "accent" | "font"> | null>;
  /** Draws some frames of a graphic alone, as JPEG. */
  drawGraphic(props: GraphicStillProps, frames: readonly number[]): Promise<Uint8Array[]>;
  now(): Date;
  log: Logger;
};

const DESIGN_TIMEOUT_MS = 6 * 60_000;
/** All the graphics of a cut: the job has an hour, and the cut itself can take most of it. */
const DESIGN_BUDGET_MS = 15 * 60_000;

export async function designGraphics(
  deps: GraphicDeps,
  input: {
    edit: Edit;
    plan: CameraPlanDoc;
    transcript: EditTranscriptDoc;
    recordings: readonly EditAsset[];
    assets: readonly EditAsset[];
    /** What the client wrote: with what is said, all a graphic can write. */
    given: string;
  },
): Promise<CameraPlanDoc> {
  const { edit } = input;
  if (!input.plan.graphics?.some((g) => g.design === null)) return input.plan;
  const style = edit.brandId ? await deps.brandStyle(edit.brandId) : null;
  const plan = fitGraphics({
    edit,
    plan: input.plan,
    transcript: input.transcript,
    assets: input.assets,
    brand: { accent: style?.accent ?? null, font: style?.font ?? null },
    brandLogo: null,
    copies: "render",
    base: "",
  });
  const graphics = plan.graphics ?? [];
  const deadline = deps.now().getTime() + DESIGN_BUDGET_MS;
  /** How long the next request can take; with no time left, what is not drawn yet is left out. */
  const timeLeft = () => {
    const left = deadline - deps.now().getTime();
    if (left < 30_000) throw new Error("No quedó tiempo para dibujarlo.");
    return Math.min(DESIGN_TIMEOUT_MS, left);
  };
  const drawn: typeof graphics = [];
  const missing: string[] = [];
  for (const graphic of graphics) {
    if (graphic.design) {
      drawn.push(graphic);
      continue;
    }
    const design = await designOne(deps, { ...input, plan, graphic, style, timeLeft }).catch(
      (error) => {
        deps.log.warn("graphic not drawn", {
          error: error instanceof Error ? error.message : error,
        });
        return null;
      },
    );
    if (design) drawn.push({ ...graphic, design });
    else missing.push(graphic.why || graphic.shows);
  }
  deps.log.info("graphics drawn", { drawn: drawn.length, missing: missing.length });
  const told = missing.map((what) =>
    `No salió un gráfico que iba a poner (${what}). Podés pedirlo de nuevo.`.slice(0, 400),
  );
  return { ...plan, graphics: drawn, doubts: [...plan.doubts, ...told] };
}

async function designOne(
  deps: GraphicDeps,
  input: Parameters<typeof designGraphics>[1] & {
    graphic: NonNullable<CameraPlanDoc["graphics"]>[number];
    style: Pick<GraphicStillProps, "accent" | "font"> | null;
    timeLeft(): number;
  },
): Promise<GraphicDesign | null> {
  const { edit, plan, transcript, graphic } = input;
  const pieces = cutPieces(transcript, plan.pieces);
  const span = graphicSpan(graphic, transcript, pieces);
  if (!span) return null;
  const seconds = Math.round((span.frames / EDIT_FPS) * 10) / 10;
  const type = plan.type ?? "brand";
  const words = transcript.phrases
    .flatMap((p) => p.words)
    .filter((w) => w.id >= graphic.at && w.id <= graphic.until && keptWord(plan, w.id))
    .map((w) => {
      const frame = wordFrame(transcript, pieces, w.id, "start") ?? span.from;
      const second = Math.round(((frame - span.from) / EDIT_FPS) * 10) / 10;
      const word = spelledWord(plan, transcript, w.id);
      const [title, other] = (["title", "second"] as const).map((face) =>
        graphicTextWidth(word, 100, face, type),
      );
      return { id: w.id, word, second, wide: Math.round(Math.max(title ?? 0, other ?? 0)) };
    });
  const accent = input.style?.accent ?? null;
  const said = transcript.phrases.flatMap((p) => p.words.map((w) => w.word)).join(" ");
  const spelled = plan.spelling.map((s) => s.word).join(" ");
  const check = (design: GraphicDesign) =>
    checkGraphic(design, {
      brief: graphic,
      words,
      seconds,
      given: `${said} ${spelled} ${input.given}`,
      accent,
      type,
    });
  const files = {
    "CLAUDE.md": GRAPHIC_RULES,
    "momento.json": graphicMoment({ brief: graphic, seconds, words, accent }),
    "datos.txt": `${edit.brief}\n${edit.facts}`.trim() || "(el cliente no cargó datos)",
  };
  const ask = async (prompt: string, images: TaskImage[]) =>
    deps.ai.run(edit, {
      task: "edit.plan",
      prompt,
      files,
      schema: graphicDesignSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: input.timeLeft(),
    });

  const scene = await sceneOf(deps, input, graphic.at);
  let answer = await ask(GRAPHIC_PROMPT, scene);
  if (!answer.ok) throw new Error(answer.error.message);
  let design = answer.data;
  let problems = check(design);
  if (problems.length > 0) {
    deps.log.info("graphic corrected", { problems });
    await deps.ai.reject(answer.runId, problems);
    answer = await ask(GRAPHIC_PROMPT + graphicCorrection(design, problems), scene);
    if (!answer.ok) throw new Error(answer.error.message);
    design = answer.data;
    problems = check(design);
  }

  // Drawn, and looked at by whoever designed it. A look that fails leaves what already passed.
  try {
    const shown: CameraGraphicSpan = {
      at: graphic.at,
      ...span,
      x: graphic.x,
      y: graphic.y,
      width: graphic.width,
      ratio: graphic.ratio,
      panel: design.panel,
      elements: timeElements(design, span, transcript, pieces),
    };
    const frames = [0.35, 0.65, 0.92].map((part) => Math.round(span.frames * part));
    const stills = await deps.drawGraphic(
      { format: edit.format, graphic: shown, accent, font: input.style?.font ?? null, type },
      frames,
    );
    const images = stills.map((data, i): TaskImage => {
      const second = ((frames[i] ?? 0) / EDIT_FPS).toFixed(1);
      return { id: `gráfico-${i + 1}`, note: `segundo ${second}`, mime: "image/jpeg", data };
    });
    const found =
      problems.length > 0 ? `\n\nEl control además encontró:\n- ${problems.join("\n- ")}` : "";
    const look = await deps.ai.run(edit, {
      task: "edit.plan",
      prompt: graphicLookPrompt(design) + found,
      files,
      schema: graphicLookSchema,
      images,
      effort: "medium",
      maxTurns: 4,
      timeoutMs: input.timeLeft(),
    });
    if (look.ok) {
      deps.log.info("graphic looked at", { good: look.data.good, problems: look.data.problems });
      const better = look.data.design;
      if (better) {
        const left = check(better);
        if (left.length === 0) return better;
        await deps.ai.reject(look.runId, left);
        // What it saw is worth keeping: once more, with what the control found in its correction.
        const last = await ask(GRAPHIC_PROMPT + graphicCorrection(better, left), scene);
        if (last.ok) {
          const still = check(last.data);
          if (still.length === 0) return last.data;
          await deps.ai.reject(last.runId, still);
        }
      }
    }
  } catch (error) {
    deps.log.warn("graphic not looked at", {
      error: error instanceof Error ? error.message : error,
    });
  }
  if (problems.length > 0) deps.log.warn("graphic left out", { problems });
  return problems.length > 0 ? null : design;
}

/** The recording on the word where the graphic comes in, for the design to sit well over it. */
async function sceneOf(
  deps: Pick<GraphicDeps, "absolute" | "frameAt">,
  input: { transcript: EditTranscriptDoc; recordings: readonly EditAsset[] },
  at: number,
): Promise<TaskImage[]> {
  const second = input.transcript.phrases.flatMap((p) => p.words).find((w) => w.id === at)?.start;
  const parts = recordingParts(input.transcript);
  const index = parts.findLastIndex((p) => second !== undefined && p.from <= second);
  const file = input.recordings[index]?.preparedFile;
  if (second === undefined || !file) return [];
  try {
    const data = await deps.frameAt(deps.absolute(file), second - (parts[index]?.from ?? 0));
    return [{ id: "video", note: "el video en ese momento", mime: "image/jpeg", data }];
  } catch {
    return [];
  }
}

import { z } from "zod";
import { EDIT_FPS } from "../edits/framing";
import { clock, normWord } from "../text";
import type { CameraVideoProps } from "./props";
import { cameraVideoFrames } from "./props";
import { CAMERA_TRANSITION_FRAMES } from "./transitions";

// The review of a cut on camera (ADR 0051), between the AI that cuts and the operator's editor. Two
// offices: image (another request looks at frames of the composed video) and sound (measured by the
// code: Claude does not listen). What is serious goes back to the cut, a limited number of times.
// No I/O.

/** How many times a cut goes back by itself. After that it goes to the operator, with what is left. */
export const CAMERA_MAX_RETURNS = 2;
/** Frames in one review: enough for every text and cut of a short, not for every second. */
export const CAMERA_REVIEW_FRAMES = 16;

export const REVIEW_OFFICES = ["image", "sound"] as const;
export type ReviewOffice = (typeof REVIEW_OFFICES)[number];
export const REVIEW_OFFICE_LABELS: Record<ReviewOffice, string> = {
  image: "Imagen",
  sound: "Sonido",
};

const problemSchema = z.object({
  /** Of the video; null: the whole of it. */
  second: z.number().min(0).nullable(),
  what: z.string().trim().min(1).max(240),
  /** What the cut should change. */
  fix: z.string().trim().min(1).max(240),
  /** Someone watching would notice it: it goes back. If not, it is only told. */
  serious: z.boolean(),
});

/** What the image office answers. */
export const cameraReviewAnswerSchema = z.object({ problems: z.array(problemSchema).max(8) });
export type CameraReviewAnswer = z.infer<typeof cameraReviewAnswerSchema>;

export type ReviewProblem = z.infer<typeof problemSchema> & { office: ReviewOffice };

/** The `check` document of an edit on camera. */
export const cameraReviewDocSchema = z.object({
  /** The version of the cut it looked at. */
  planVersion: z.number().int().min(1),
  /** 1: the AI's cut as it came; 2 and 3: after going back. */
  round: z.number().int().min(1),
  /** The offices that could do their work. */
  done: z.array(z.enum(REVIEW_OFFICES)),
  problems: z.array(problemSchema.extend({ office: z.enum(REVIEW_OFFICES) })),
  /** `back`: to the cut again. `pass`: to the operator, clean or with what is left. */
  verdict: z.enum(["back", "pass"]),
});
export type CameraReviewDoc = z.infer<typeof cameraReviewDocSchema>;

/** Which round reviews this cut: the one after the review that sent it back, or the first. */
export function reviewRound(previous: CameraReviewDoc | null, planVersion: number): number {
  return previous?.verdict === "back" && previous.planVersion === planVersion - 1
    ? previous.round + 1
    : 1;
}

export function reviewVerdict(
  problems: readonly Pick<ReviewProblem, "serious">[],
  round: number,
): CameraReviewDoc["verdict"] {
  return round <= CAMERA_MAX_RETURNS && problems.some((p) => p.serious) ? "back" : "pass";
}

/** The problems a new cut has to correct, or none if the review was of another one. */
export const problemsToCorrect = (
  review: CameraReviewDoc | null,
  planVersion: number,
): ReviewProblem[] =>
  review?.verdict === "back" && review.planVersion === planVersion
    ? review.problems.filter((p) => p.serious)
    : [];

const problemLine = (p: ReviewProblem) =>
  `- ${p.second === null ? "En todo el video" : `En ${clock(p.second)}`}: ${p.what} → ${p.fix}`;

/** Added to the request of the cut that goes back. */
export const cameraReviewCorrection = (problems: readonly ReviewProblem[]) =>
  `Se armó el video con el corte actual (\`plan-actual.json\`) y el chequeo encontró esto:\n${problems.map(problemLine).join("\n")}\n\nCorregí solo eso y dejá igual todo lo demás. Si algo no se puede corregir con lo que hay, dejalo y decilo en \`doubts\`. Devolvé solo el objeto que pide el schema, con el corte entero.`;

// ───────────── image ─────────────

export type ReviewFrame = { frame: number; shows: string };

/**
 * The frames worth a look: every text once it is in, the start of each take, both sides of a cut and
 * the end card. With too many, the cuts go first: the texts are what most often goes wrong.
 */
export function reviewFrames(
  props: Pick<
    CameraVideoProps,
    "pieces" | "covers" | "hook" | "behind" | "signs" | "steps" | "compare" | "closing" | "sideLogo"
  > & {
    shots?: CameraVideoProps["shots"];
    labels?: CameraVideoProps["labels"];
    graphics?: CameraVideoProps["graphics"];
    transitions?: CameraVideoProps["transitions"];
    panel?: CameraVideoProps["panel"];
  },
  max = CAMERA_REVIEW_FRAMES,
): ReviewFrame[] {
  const last = cameraVideoFrames(props) - 1;
  const texts: ReviewFrame[] = [];
  /** Past its entrance, before it leaves. */
  const middle = (span: { from: number; frames: number }) =>
    span.from + Math.round(span.frames * 0.6);
  if (props.hook) {
    texts.push({
      frame: Math.round(props.hook.frames * 0.6),
      shows: `el texto del comienzo «${props.hook.text}»`,
    });
  }
  // Each scene of the panel twice: at half of it and complete, just before it goes.
  for (const { from, frames, items } of props.panel?.scenes ?? []) {
    const what = items.map((item) => item.text).filter(Boolean);
    const shows = `el panel, con ${what.length > 0 ? `«${what.join("», «")}»` : "una imagen"}`;
    if (items.length > 1) {
      texts.push({ frame: from + Math.round(frames * 0.45), shows: `${shows}, a medio completar` });
    }
    texts.push({ frame: from + frames - 9, shows: `${shows}, completo` });
  }
  for (const text of props.behind) {
    texts.push({ frame: middle(text), shows: `el texto grande «${text.text}»` });
  }
  for (const sign of props.signs) {
    texts.push({ frame: middle(sign), shows: `el cartel «${sign.text}»` });
  }
  if (props.steps) {
    const { from, frames } = props.steps;
    texts.push({ frame: from + Math.round(frames * 0.9), shows: "la lista de pasos completa" });
  }
  if (props.compare) {
    const { from, frames } = props.compare;
    texts.push({ frame: from + Math.round(frames * 0.9), shows: "la comparación completa" });
  }
  if (props.sideLogo) texts.push({ frame: middle(props.sideLogo), shows: "el logo al costado" });
  for (const label of props.labels ?? []) {
    texts.push({ frame: middle(label), shows: `el texto «${label.text}»` });
  }
  for (const graphic of props.graphics ?? []) {
    texts.push({
      frame: graphic.from + Math.round(graphic.frames * 0.85),
      shows: "un gráfico, casi completo",
    });
  }
  if (props.closing)
    texts.push({
      frame: middle(props.closing),
      shows: props.closing.over ? "la frase del cierre, sobre la persona" : "la placa final",
    });

  const takes = props.covers.map((c) => ({ frame: middle(c), shows: "una toma encima" }));
  // The camera the AI decided, once it has arrived.
  const camera = (props.shots ?? [])
    .filter((s) => s.over !== undefined && s.zoom > 1)
    .map((s) => ({
      frame: s.at + (s.over ?? 0),
      shows: `la cámara cerca (zoom ${s.zoom.toFixed(2)})`,
    }));
  // Caught halfway, a transition looks like something broken, and the AI takes good ones out.
  const clear = (frame: number, side: "before" | "after") => {
    const span = (props.transitions ?? [])
      .map(({ at, kind }) => ({
        from: at - CAMERA_TRANSITION_FRAMES[kind].before,
        to: at + CAMERA_TRANSITION_FRAMES[kind].after,
      }))
      .find((t) => frame >= t.from && frame <= t.to);
    if (!span) return frame;
    return side === "before" ? span.from - 1 : span.to + 1;
  };
  const cuts = props.pieces.slice(1).flatMap((piece) => [
    { frame: clear(piece.from - 1, "before"), shows: "justo antes de un corte" },
    { frame: clear(piece.from, "after"), shows: "justo después de ese corte" },
  ]);

  const chosen = new Map<number, string>();
  for (const { frame, shows } of [...texts, ...takes, ...camera, ...cuts]) {
    if (chosen.size >= max) break;
    const at = Math.min(last, Math.max(0, frame));
    if (!chosen.has(at)) chosen.set(at, shows);
  }
  return [...chosen].map(([frame, shows]) => ({ frame, shows })).sort((a, b) => a.frame - b.frame);
}

/** The name of a frame, for the AI to say where it saw something. */
export const reviewFrameName = ({ frame, shows }: ReviewFrame) =>
  `segundo ${(frame / EDIT_FPS).toFixed(1)} · ${shows}`;

export const CAMERA_REVIEW_RULES = `# Chequeo de imagen de un video a cámara
Otra persona armó el video. Vos lo mirás antes de que lo vea quien lo pidió: recibís cuadros del video ya terminado, cada uno con su segundo y qué hay ahí. \`plan-actual.json\` es el corte y \`pedido.txt\`, lo que se quería.

## Qué buscar
- Un texto que tapa los ojos o la boca, que se corta contra el borde, que se pisa con otro o que no se lee contra el fondo.
- Una toma encima que no tiene que ver con lo que se dice, o que tapa a la persona justo cuando muestra algo.
- La cámara demasiado cerca: la cara cortada, o lo que se señala afuera del cuadro. Se arregla con menos zoom o sacando esa decisión de \`camera\`.
- Un cuadro negro, vacío o roto.
- El panel claro de arriba: vacío, con un texto cortado o muy chico, algo que la cabeza tapa y no se lee, o un ícono o una imagen que no tiene que ver con lo que dice.
- Sin sonido, con esos cuadros en orden, no se entiende de qué habla: decí qué falta mostrar.
- Un cartel o un texto con una falta de ortografía, o que dice algo distinto de lo que se habla.

## Qué no es un problema
- Si está \`cambio.txt\`, el cliente ya había visto el video y pidió solo ese cambio: es serio únicamente lo que trajo ese cambio. Lo que ya estaba, va con \`serious\` en false.
- La cabeza por delante del borde del panel: es a propósito. Una escena del panel a medio completar: las cosas entran cuando se las nombra.
- Un texto grande que la cabeza tapa un poco pero se lee entero está bien: va detrás a propósito.
- Los subtítulos, los colores, las letras y el estilo: los eligió la persona.
- Textos que ya venían pegados en la grabación (no están en \`plan-actual.json\`): no se pueden sacar. Solo importa si uno nuestro queda encima.
- Un gesto a medias o una cara movida en un cuadro suelto: en movimiento no se nota.
- Una transición o un texto a medio entrar o salir (una franja, un borrón, un color que cruza el cuadro, letras transparentes o enormes): en un cuadro suelto parece roto, en movimiento es el efecto. No pidas sacarlos.
- Los números y los hechos: los controla otro.

## Cómo contestar
- \`problems\`: solo lo que ves en los cuadros, como mucho ocho. Si está bien, **vacío**: no busques algo para decir.
- \`second\`: el del cuadro donde se ve.
- \`what\`: qué se ve mal, en una frase, en rioplatense y sin tecnicismos: lo lee quien pidió el video.
- \`fix\`: qué cambiar en el corte: ponerlo en otra palabra, que dure menos, sacarlo o, si no queda otra, acortarlo; sacar o cambiar esa toma. El lugar exacto y el tamaño los pone el programa: no pidas moverlo.
- \`serious\`: true solo si alguien mirando el video en el celular lo notaría y le molestaría.`;

export const CAMERA_REVIEW_PROMPT =
  "Mirá los cuadros uno por uno y decí qué está mal. Devolvé solo el objeto que pide el schema.";

// ───────────── sound ─────────────

/** A pause longer than this in the talk is a hole. */
const HOLE_SECONDS = 1.6;
/** How far from its place a word can be heard: Whisper's times are not exact. */
const NEAR_SECONDS = 1.2;
/** How many words at each side of a cut are checked. */
const EDGE_WORDS = 2;

export type SoundMeasure = {
  /** Loudness of the finished sound (LUFS) and its loudest point (dBFS); null: not measured. */
  loudness: number | null;
  peak: number | null;
  /** What Whisper heard in the mix; null: it could not listen. */
  heard: readonly { word: string; start: number }[] | null;
};

/**
 * What the code finds in the sound. Words: only the ones next to a cut, which are the ones a cut can
 * eat; Whisper writes the others differently for reasons that are not the edit's.
 */
export function soundProblems(
  props: Pick<CameraVideoProps, "pieces" | "closing" | "captions">,
  measure: SoundMeasure,
): ReviewProblem[] {
  const problems: ReviewProblem[] = [];
  const add = (second: number | null, what: string, fix: string, serious: boolean) =>
    problems.push({ office: "sound", second, what, fix, serious });
  const talk = props.pieces.reduce((sum, piece) => sum + piece.frames, 0) / EDIT_FPS;

  if (measure.loudness !== null && Math.abs(measure.loudness + 14) > 2) {
    const how = measure.loudness < -14 ? "bajo" : "alto";
    add(null, `El volumen general quedó ${how}.`, "Revisalo en Sonido.", false);
  }
  if (measure.peak !== null && measure.peak > -0.3) {
    add(null, "El sonido satura en algún golpe.", "Bajá los efectos en Sonido.", false);
  }
  // Where nobody talks, from the words that stayed: under the music, a silence cannot be measured.
  const spoken = props.captions.words;
  for (const [i, word] of spoken.entries()) {
    const length = (spoken[i + 1]?.start ?? talk) - word.end;
    if (length <= HOLE_SECONDS) continue;
    add(
      word.end,
      `Quedan ${length.toFixed(1).replace(".", ",")} segundos sin que se hable.`,
      "Cortá ese silencio: terminá el tramo antes o empezá el siguiente después.",
      true,
    );
  }
  if (measure.heard === null) {
    add(null, "No se pudo escuchar si quedó una palabra cortada.", "Escuchá los cortes.", false);
  }
  if (measure.heard && measure.heard.length > 0) {
    const heard = measure.heard.map((h) => ({ word: normWord(h.word), start: h.start }));
    const { words } = props.captions;
    for (const piece of props.pieces) {
      const from = piece.from / EDIT_FPS;
      const to = (piece.from + piece.frames) / EDIT_FPS;
      const inside = words.filter((w) => w.start >= from - 0.01 && w.start < to);
      const edges = new Set([...inside.slice(0, EDGE_WORDS), ...inside.slice(-EDGE_WORDS)]);
      // One word missing can be Whisper's; the two together at an edge are the cut's.
      const missing = [...edges].filter((w) => !isHeard(w, heard));
      for (const side of [inside.slice(0, EDGE_WORDS), inside.slice(-EDGE_WORDS)]) {
        const [first] = side;
        if (!first || side.length < EDGE_WORDS || !side.every((w) => missing.includes(w))) continue;
        const said = side.map((w) => w.word).join(" ");
        if (problems.some((p) => p.second === first.start)) continue;
        add(
          first.start,
          `«${said}» no se entiende: puede haber quedado cortado.`,
          "Dejá una palabra más de ese lado del corte, o sacá esa parte entera.",
          true,
        );
      }
    }
  }
  return problems;
}

function isHeard(
  said: { word: string; start: number },
  heard: readonly { word: string; start: number }[],
): boolean {
  const word = normWord(said.word);
  if (word === "") return true;
  return heard.some(
    (h) =>
      Math.abs(h.start - said.start) <= NEAR_SECONDS &&
      // «vas a» can be heard as «vasa», and a plural lose its «s».
      (h.word === word ||
        (word.length > 2 && h.word.includes(word)) ||
        (h.word.length > 2 && word.includes(h.word))),
  );
}

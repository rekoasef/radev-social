// Where the person points while they talk (ADR 0053, D3): «poné una frase acá». The frames around
// those words are looked at on their own: asked together with the whole cut,
// the AI misses the finger. No I/O.
import { z } from "zod";
import { LOOK_SIDE } from "../edits/prepare";
import type { Transcript } from "../transcript";
import type { CameraLabel } from "./labels";
import { letters } from "./letters";
import { partIndexAt } from "./recordings";

/** Words that point at a place: what they mean is only seen in the picture. */
const POINTING = new Set(["aca", "aqui", "ahi", "alla", "alli", "esto", "eso", "atras", "costado"]);
/** Seconds after the word starts: the hand goes with it or just after. */
const LOOKS = [0.3, 0.55];
/** The most words looked at: spread over the talk if there are more. */
const WORDS_MAX = 12;

export type PointingLook = { at: number; part: number; second: number; word: string };

/** Where to look in the recordings: `second` is of that recording. */
export function pointingLooks(transcript: Transcript): PointingLook[] {
  const parts = transcript.parts ?? [];
  const words = transcript.phrases
    .flatMap((p) => p.words)
    .filter((w) => POINTING.has(letters(w.word)));
  const every = Math.ceil(words.length / WORDS_MAX);
  return words
    .filter((_, i) => i % every === 0)
    .flatMap((w) => {
      const part = parts.length > 0 ? partIndexAt(parts, w.start) : 0;
      const from = parts[part]?.from ?? 0;
      return LOOKS.map((after) => ({
        at: w.id,
        part,
        second: Math.round((w.start - from + after) * 100) / 100,
        word: w.word,
      }));
    });
}

/** In pixels of the frame it was shown: the AI counts in pixels, even when asked for parts. */
const spot = z.object({ x: z.number().min(0).max(LOOK_SIDE), y: z.number().min(0).max(LOOK_SIDE) });
export const pointingAnswerSchema = z.object({
  words: z.array(
    z.object({
      /** The number of the word. */
      at: z.number().int().min(0),
      /** What the hand does, or what they show. */
      shows: z.string().trim().max(200),
      /** The finger that points at somewhere of the picture; null: it does not. */
      finger: z.object({ base: spot, tip: spot }).nullable(),
    }),
  ),
});
export type CameraPointing = {
  at: number;
  shows: string;
  /** Where a text goes so that the finger points at it, from 0 to 1. */
  place: { x: number; y: number } | null;
}[];

/** How far from the tip the text's center goes, in parts of the short side. */
const BEYOND = 0.3;

/**
 * From the finger to the place it points at: the AI sees well where the finger is, and badly where
 * it leads, so that is worked out here.
 */
export function pointedPlaces(
  words: z.infer<typeof pointingAnswerSchema>["words"],
  frame: ReturnType<typeof lookSize>,
): CameraPointing {
  const short = Math.min(frame.width, frame.height);
  return words.map(({ at, shows, finger }) => {
    if (!finger) return { at, shows, place: null };
    const { base, tip } = finger;
    const x = tip.x - base.x;
    const y = tip.y - base.y;
    const long = Math.hypot(x, y);
    // Pointing at the camera, there is no direction in the picture.
    if (long < short * 0.03) return { at, shows, place: null };
    const reach = (BEYOND * short) / long;
    const part = (pixels: number, side: number) =>
      Math.round(Math.min(0.95, Math.max(0.05, pixels / side)) * 100) / 100;
    return {
      at,
      shows,
      place: {
        x: part(tip.x + x * reach, frame.width),
        y: part(tip.y + y * reach, frame.height),
      },
    };
  });
}

/** How big the frames are, for a recording of that size. */
export function lookSize({ width, height }: { width: number; height: number }) {
  const scale = LOOK_SIDE / Math.max(width, height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export const pointingRules = ({
  width,
  height,
}: {
  width: number;
  height: number;
}) => `# Adónde señala

Te paso cuadros de una persona que habla a cámara, tomados justo cuando dice «acá», «ahí», «esto»… Cada nota dice el número de la palabra. Los cuadros miden ${width} × ${height} píxeles, contando desde arriba a la izquierda.

Devolvé una entrada por palabra, mirando juntos sus cuadros (la mano llega un instante después de la palabra: vale donde se queda quieta):

- \`at\`: el número de la palabra.
- \`shows\`: qué hace la mano o qué muestra, en pocas palabras.
- \`finger\`: si señala con el dedo un lugar del cuadro, dónde está ese dedo **en el último cuadro de la palabra**: \`base\` (el nudillo del que sale) y \`tip\` (la punta), cada uno con \`x\` e \`y\` en píxeles. null si no señala un lugar: gesticula, tiene la mano abierta, apunta a la cámara o a sí misma.

Medí cada cuadro de nuevo: si señala varias veces, el dedo casi nunca está a la misma altura.
`;

export const POINTING_PROMPT = "Mirá los cuadros y decí adónde señala en cada palabra.";

/** What the cut reads (`senala.json`). */
export const pointingJson = (pointing: CameraPointing): string => JSON.stringify(pointing, null, 1);

/** A new text on a word where they point goes where they point; one from before stays. */
export function labelsWherePointed(
  labels: readonly CameraLabel[],
  pointing: CameraPointing,
  before: readonly CameraLabel[],
): CameraLabel[] {
  return labels.map((label) => {
    const place = pointing.find((p) => p.at === label.at)?.place;
    return !place || before.some((b) => b.at === label.at) ? label : { ...label, ...place };
  });
}

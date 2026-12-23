// How the texts of an on-camera video come in (ADR 0048), chosen by the operator. The timing is
// decided here, so that a long phrase is never still coming in when it has to leave. No I/O.
import { z } from "zod";

export const cameraMotionSchema = z.enum([
  "jump",
  "letters",
  "typewriter",
  "underline",
  "highlight",
]);
export type CameraMotion = z.infer<typeof cameraMotionSchema>;

/** How the panel names them. */
export const CAMERA_MOTION_LABELS: Record<CameraMotion, { name: string; hint: string }> = {
  jump: { name: "Salto", hint: "Las palabras entran de a una, con un salto." },
  letters: { name: "Letra por letra", hint: "Cada letra sube a su lugar, una detrás de otra." },
  typewriter: { name: "Máquina de escribir", hint: "Se escribe solo, con el cursor." },
  underline: { name: "Subrayado", hint: "Después de entrar, un trazo subraya el título." },
  highlight: {
    name: "Resaltador",
    hint: "Después de entrar, una franja de color marca el título.",
  },
};

/** The ones that go letter by letter; the others mark the title once it is there. */
export const byLetter = (motion: CameraMotion): motion is "letters" | "typewriter" =>
  motion === "letters" || motion === "typewriter";

export const marksTitle = (motion: CameraMotion): motion is "underline" | "highlight" =>
  motion === "underline" || motion === "highlight";

/** When a title that came in by words gets its mark, in frames since it started. */
export const MARK_AT = 16;
/** How long the mark takes to be drawn, in frames. */
export const MARK_FRAMES = 10;
/** When a sign's text starts, in frames since the sign comes in. */
export const SIGN_LANDS = 6;
/** When the end card's phrase starts, in frames since the talk ends: after the logo, if any. */
export const closingSpeaks = (logo: boolean): number => (logo ? 18 : 6);

/** Frames from one letter to the next, when there is time. */
const PACE = { letters: 1.2, typewriter: 2 } as const;
/** How much of its time on screen a text can take to come in. */
const COMING_IN = 0.4;

/** The letters of a text that come in one by one: the spaces do not count. */
export const lettersIn = (text: string): number => [...text.replace(/\s+/g, "")].length;

/** Frames from one letter to the next for a text that is `frames` on screen. */
export const letterPace = (
  motion: "letters" | "typewriter",
  letters: number,
  frames: number,
): number => Math.min(PACE[motion], (frames * COMING_IN) / Math.max(1, letters));

// How the texts of an on-camera video come in (ADR 0048), chosen by the operator. The timing is
// decided here, so that a long phrase is never still coming in when it has to leave. No I/O.
import { z } from "zod";

export const cameraMotionSchema = z.enum([
  "jump",
  "letters",
  "typewriter",
  "underline",
  "highlight",
  "focus",
  "slam",
  "curtain",
  "decode",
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
  focus: { name: "Enfoque", hint: "Las palabras llegan borrosas y se ponen nítidas." },
  slam: { name: "Golpe", hint: "Cada palabra cae enorme y se clava en su lugar." },
  curtain: { name: "Persiana", hint: "Las palabras suben desde atrás de una línea." },
  decode: { name: "Descifrado", hint: "Las letras cambian al azar hasta formar la palabra." },
};

/** The ones timed by their letters; the others go by words, and some mark the title after. */
export type TimedMotion = Exclude<CameraMotion, "jump" | "underline" | "highlight">;
export const byLetter = (motion: CameraMotion): motion is TimedMotion =>
  motion !== "jump" && !marksTitle(motion);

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
const PACE: Record<TimedMotion, number> = {
  letters: 1.2,
  typewriter: 2,
  focus: 1.1,
  slam: 1.5,
  curtain: 1.1,
  decode: 1.2,
};
/** How much of its time on screen a text can take to come in. */
const COMING_IN = 0.4;

/** How long a word of `slam` takes to land, in frames. */
export const SLAM_FRAMES = 5;
/** How long a letter of `decode` keeps changing before it is the right one, in frames. */
export const DECODING = 9;

/** The letters of a text that come in one by one: the spaces do not count. */
export const lettersIn = (text: string): number => [...text.replace(/\s+/g, "")].length;

/** Frames from one letter to the next for a text that is `frames` on screen. */
export const letterPace = (motion: TimedMotion, letters: number, frames: number): number =>
  Math.min(PACE[motion], (frames * COMING_IN) / Math.max(1, letters));

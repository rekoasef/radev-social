// The transitions of an on-camera video (ADR 0052, B2): what happens to the picture around a cut,
// the same for a cut of the talk, a take coming in and the way back. All of it by code: a
// transformation, a blur or a flat color, never another file. The change itself is always at `at`,
// when the picture is most hidden. No I/O.
import { z } from "zod";

export const cameraTransitionSchema = z.enum([
  "sweep",
  "drop",
  "zoom",
  "spin",
  "blur",
  "flash",
  "band",
  "blink",
  "glitch",
]);
export type CameraTransition = z.infer<typeof cameraTransitionSchema>;

/** How the panel names them, and what the AI reads to choose one. */
export const CAMERA_TRANSITION_LABELS: Record<CameraTransition, { name: string; hint: string }> = {
  sweep: { name: "Barrido", hint: "La cámara gira rápido hacia un costado." },
  drop: { name: "Caída", hint: "La imagen cae y la otra llega desde arriba." },
  zoom: { name: "Zoom", hint: "Se mete en la imagen y sale en la otra." },
  spin: { name: "Giro", hint: "La imagen gira y la otra termina la vuelta." },
  blur: { name: "Desenfoque", hint: "Se va de foco y vuelve en la otra. Suave." },
  flash: { name: "Destello", hint: "Un golpe de luz blanca, como una foto." },
  band: {
    name: "Franja de color",
    hint: "Una franja del color de la marca cruza y tapa el corte.",
  },
  blink: { name: "Parpadeo", hint: "Dos bandas negras se cierran y se abren, como un ojo." },
  glitch: {
    name: "Interferencia",
    hint: "Los colores se separan y tiemblan, como una señal mala.",
  },
};

/** `at`: the frame of the video where one picture gives way to the other; `side`: where it goes. */
export type CameraTransitionCue = { kind: CameraTransition; at: number; side: -1 | 1 };

/** Frames before and after the change. */
export const CAMERA_TRANSITION_FRAMES: Record<CameraTransition, { before: number; after: number }> =
  {
    sweep: { before: 4, after: 6 },
    drop: { before: 4, after: 7 },
    zoom: { before: 5, after: 8 },
    spin: { before: 5, after: 8 },
    blur: { before: 6, after: 8 },
    flash: { before: 2, after: 8 },
    band: { before: 7, after: 7 },
    blink: { before: 4, after: 5 },
    glitch: { before: 4, after: 5 },
  };

export type TransitionMove = {
  /** The whole picture, in parts of its size; `scale` hides the edges it would show. */
  x: number;
  y: number;
  scale: number;
  /** Degrees. */
  rotate: number;
  /** How much it blurs across and down, in parts of the width. */
  blur: { x: number; y: number };
  /** The white light over it, from 0 to 1. */
  light: number;
  /** The colored strip: from where to where across, from 0 to 1; null: none. */
  band: { from: number; to: number } | null;
  /** How much of the height the two black strips cover, from 0 to 1. */
  lids: number;
  /** How far apart the colors go, in parts of the width. */
  apart: number;
};

const STILL: TransitionMove = {
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  blur: { x: 0, y: 0 },
  light: 0,
  band: null,
  lids: 0,
  apart: 0,
};

/** How much bigger a picture has to be not to show its corners when it turns. */
const turned = (degrees: number, long: number) => {
  const angle = (Math.abs(degrees) * Math.PI) / 180;
  return Math.cos(angle) + long * Math.sin(angle);
};

/** What the transition does on a frame. `long`: the frame's long side over its short one. */
export function transitionMove(
  cues: readonly CameraTransitionCue[],
  frame: number,
  long = 16 / 9,
): TransitionMove | null {
  const cue = cues.find(({ kind, at }) => {
    const { before, after } = CAMERA_TRANSITION_FRAMES[kind];
    return frame >= at - before && frame < at + after;
  });
  if (!cue) return null;
  const { before, after } = CAMERA_TRANSITION_FRAMES[cue.kind];
  const since = frame - cue.at;
  const going = since < 0;
  /** From 0 to 1 until the change, and from 1 to 0 after it. */
  const line = going ? (since + before + 1) / (before + 1) : 1 - since / after;
  // Out faster and faster; in slower and slower.
  const p = going ? line ** 2 : line ** 3;
  const way = going ? 1 : -1;
  switch (cue.kind) {
    case "sweep": {
      const x = way * cue.side * 0.15 * p;
      return { ...STILL, x, scale: 1 + 2 * Math.abs(x) + 0.14 * p, blur: { x: 0.035 * p, y: 0 } };
    }
    case "drop": {
      const y = way * 0.13 * p;
      return { ...STILL, y, scale: 1 + 2 * Math.abs(y) + 0.14 * p, blur: { x: 0, y: 0.05 * p } };
    }
    case "zoom":
      return {
        ...STILL,
        scale: 1 + (going ? 1.3 : 0.45) * p,
        blur: { x: 0.012 * p, y: 0.012 * p },
      };
    case "spin": {
      const rotate = way * cue.side * 24 * p;
      return {
        ...STILL,
        rotate,
        scale: turned(rotate, long) + 0.06 * p,
        blur: { x: 0.01 * p, y: 0.01 * p },
      };
    }
    case "blur": {
      const soft = line * line * (3 - 2 * line);
      return { ...STILL, scale: 1 + 0.14 * soft, blur: { x: 0.035 * soft, y: 0.035 * soft } };
    }
    case "flash":
      return {
        ...STILL,
        light: going ? 0.5 * line : 0.95 * line ** 1.6,
        scale: 1 + (going ? 0 : 0.05 * p),
      };
    case "band":
      // It covers everything on the change, and goes on the same way.
      return { ...STILL, band: going ? { from: 0, to: line } : { from: 1 - line, to: 1 } };
    case "blink":
      return { ...STILL, lids: going ? line : line ** 1.5 };
    case "glitch": {
      const beat = (Math.abs(since) * 7) % 3;
      const x = (beat - 1) * 0.03 * line;
      const y = ((beat * 5) % 3) * 0.008 * line;
      const apart = (beat + 1) * 0.012 * line;
      // The colors go apart after it is made bigger: their edges have to be out too.
      const out = Math.max(Math.abs(x) + apart, y);
      return { ...STILL, x, y, scale: 1 + 2 * out, apart };
    }
  }
}

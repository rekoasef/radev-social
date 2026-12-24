// The transitions of an on-camera video (ADR 0052, B2): what happens to the picture around a cut,
// the same for a cut of the talk, a take coming in and the way back. All of it by code: a
// transformation, a blur or a flat color, never another file. The change itself is always at `at`,
// when the picture is most hidden. No I/O.
import { z } from "zod";
import { EDIT_FPS } from "../edits/framing";
import type { CoverEnter } from "./shots";
import type { CameraStyle } from "./style";

export const cameraTransitionSchema = z.enum([
  "sweep",
  "drop",
  "zoom",
  "spin",
  "blur",
  "flash",
  "band",
  "glitch",
]);
export type CameraTransition = z.infer<typeof cameraTransitionSchema>;

/** What a cut keeps: one for the whole video, or how it was before there were any. */
export const cameraTransitionChoiceSchema = z.enum(["none", ...cameraTransitionSchema.options]);
export type CameraTransitionChoice = z.infer<typeof cameraTransitionChoiceSchema>;

/** How the panel names them, and what the AI reads to choose one. */
export const CAMERA_TRANSITION_LABELS: Record<
  CameraTransitionChoice,
  { name: string; hint: string }
> = {
  none: { name: "Sin transición", hint: "Corte seco en la charla; las tomas entran como siempre." },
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
    glitch: { before: 4, after: 5 },
  };

/** The least time between two, in frames: on every cut they would tire, whatever the style. */
export const TRANSITION_GAP: Record<CameraStyle, number> = {
  lively: 4 * EDIT_FPS,
  energetic: 3 * EDIT_FPS,
  sober: 6 * EDIT_FPS,
};
/** The white light, less often than any other. */
const FLASH_GAP = 8 * EDIT_FPS;

type Span = { from: number; frames: number };

/**
 * On which cuts of the video its transition goes. The ones that need it most choose first: another
 * recording, a take coming in, a cut of the talk and, last, the way back from a take.
 */
export function cameraTransitions(input: {
  kind: CameraTransition;
  style: CameraStyle;
  pieces: readonly (Span & { person: number })[];
  covers: readonly (Span & { split: boolean; enter: CoverEnter })[];
  /** What has to stay in its place: the texts behind the person, the logo beside the face. */
  still: readonly Span[];
  /** Where the talk ends: none on the end card. */
  talk: number;
}): CameraTransitionCue[] {
  const { kind, pieces, covers, still, talk } = input;
  const { before, after } = CAMERA_TRANSITION_FRAMES[kind];
  const meets = (spans: readonly Span[], from: number, to: number) =>
    spans.some((s) => from < s.from + s.frames && to > s.from);
  const free = (at: number) =>
    at - before >= 0 && at + after <= talk && !meets(still, at - before, at + after);
  // Under a take a cut is not seen; half a screen does not move with the other.
  const open = (at: number) => free(at) && !meets(covers, at - before, at + after);
  const cuts = pieces.slice(1).filter((p) => open(p.from));
  const other = (p: Span & { person: number }) =>
    pieces[pieces.indexOf(p as (typeof pieces)[number]) - 1]?.person !== p.person;
  const splits = covers.filter((c) => c.split);
  const whole = (at: number) => free(at) && !meets(splits, at - before, at + after);
  const wanted = [
    cuts.filter(other).map((p) => p.from),
    covers.filter((c) => !c.split && c.enter !== "none" && whole(c.from)).map((c) => c.from),
    cuts.filter((p) => !other(p)).map((p) => p.from),
    // Back to the person, and not to another take right after.
    covers
      .map((c) => c.from + c.frames)
      .filter((at) => whole(at) && !meets(covers, at, at + EDIT_FPS)),
  ];
  const gap = Math.max(TRANSITION_GAP[input.style], kind === "flash" ? FLASH_GAP : 0);
  const placed: number[] = [];
  for (const group of wanted) {
    for (const at of group.sort((a, b) => a - b)) {
      if (placed.every((p) => Math.abs(p - at) >= gap)) placed.push(at);
    }
  }
  // Each one goes to the other side than the one before.
  return placed.sort((a, b) => a - b).map((at, i) => ({ kind, at, side: i % 2 ? -1 : 1 }));
}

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

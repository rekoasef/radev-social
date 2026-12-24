// How the camera keeps moving while the person talks (ADR 0052, B3), on top of the shots of each cut
// and the strong words. All by code, over the recording as it is. No I/O.
import { z } from "zod";
import { EDIT_FPS } from "../edits/framing";
import type { CameraShot } from "./shots";
import { CAMERA_MOVES, type CameraStyle } from "./style";

export const cameraMovementSchema = z.enum(["push", "pull", "steps", "pan", "handheld", "tilt"]);
export type CameraMovement = z.infer<typeof cameraMovementSchema>;

/** What a cut keeps: one for the whole video, or only the slow drift it always had. */
export const cameraMovementChoiceSchema = z.enum(["none", ...cameraMovementSchema.options]);
export type CameraMovementChoice = z.infer<typeof cameraMovementChoiceSchema>;

export const CAMERA_MOVEMENT_LABELS: Record<CameraMovementChoice, { name: string; hint: string }> =
  {
    none: { name: "Sin movimiento", hint: "La cámara casi quieta, como siempre." },
    push: {
      name: "Acercamiento",
      hint: "Se acerca a la cara de a poco, hasta el final de la parte.",
    },
    pull: { name: "Alejamiento", hint: "Empieza cerca y se abre." },
    steps: { name: "Escalones", hint: "Se acerca de a saltos, tres por parte." },
    pan: { name: "Paneo", hint: "Se corre despacio hacia un costado." },
    handheld: { name: "Cámara en mano", hint: "Se mueve apenas, como si alguien la sostuviera." },
    tilt: { name: "Inclinada", hint: "Entra torcida y se va enderezando." },
  };

/** On a stretch of a piece of the talk; `side`: where it goes. */
export type CameraMovementCue = {
  kind: CameraMovement;
  from: number;
  frames: number;
  side: -1 | 1;
  /** How much closer it can get there. */
  reach: number;
  /** It stops before the piece does: something comes in that needs the camera still. */
  settles: boolean;
  /** It starts after the piece did, for the same reason. */
  late: boolean;
};

type Span = { from: number; frames: number };

/** Shorter than this a movement is only a twitch. */
const LEAST = 1.5 * EDIT_FPS;
/** How long it takes to come in or to settle when there is no cut to hide it. */
const SETTLE = 20;
/** What opens or straightens does it in this long at most, however long the piece is. */
const OPENING = 3 * EDIT_FPS;
/** How much closer it gets, at least and at most. */
const REACH = { least: 0.12, most: 0.4 };

/** Where the movement goes: on each piece of the talk, but while something needs the camera still. */
export function cameraMovements(input: {
  kind: CameraMovement;
  style: CameraStyle;
  pieces: readonly Span[];
  shots: readonly CameraShot[];
  /** The texts placed by where the head is, the logo beside the face and the split screen. */
  still: readonly Span[];
}): CameraMovementCue[] {
  const { kind, style, pieces, shots } = input;
  const still = [...input.still].sort((a, b) => a.from - b.from);
  const cues: CameraMovementCue[] = [];
  for (const piece of pieces) {
    const end = piece.from + piece.frames;
    const free: { from: number; to: number }[] = [];
    let from = piece.from;
    for (const span of still) {
      if (span.from >= end || span.from + span.frames <= from) continue;
      if (span.from > from) free.push({ from, to: span.from });
      from = Math.max(from, span.from + span.frames);
    }
    if (from < end) free.push({ from, to: end });
    for (const { from, to } of free) {
      const late = from > piece.from;
      if (to - from < LEAST) continue;
      // They open the piece: in the middle of it they would first have to go the other way.
      if (late && (kind === "pull" || kind === "tilt")) continue;
      const before = shots.filter((s) => s.at <= from).at(-1);
      const closest = Math.max(
        before?.zoom ?? 1,
        ...shots.filter((s) => s.at > from && s.at < to).map((s) => s.zoom),
      );
      const room = CAMERA_MOVES[style].most - closest;
      cues.push({
        kind,
        from,
        frames: to - from,
        // Each one goes to the other side than the one before.
        side: cues.length % 2 ? -1 : 1,
        reach: Math.min(REACH.most, Math.max(REACH.least, room)),
        settles: to < end,
        late,
      });
    }
  }
  return cues;
}

export type MovementMove = {
  /** Added to how close the camera is. */
  zoom: number;
  /** The whole picture, in parts of its width and height. */
  x: number;
  y: number;
  /** Degrees. */
  rotate: number;
  /** What hides the edges that all that would show. */
  scale: number;
};

const radians = (degrees: number) => (Math.abs(degrees) * Math.PI) / 180;

/** How much bigger the picture has to be to fill the frame once moved. */
export function movementScale(
  { x, y, rotate }: Pick<MovementMove, "x" | "y" | "rotate">,
  { width, height }: { width: number; height: number },
): number {
  const a = radians(rotate);
  const across = width / 2 + Math.abs(x) * width;
  const down = height / 2 + Math.abs(y) * height;
  return Math.max(
    (across * Math.cos(a) + down * Math.sin(a)) / (width / 2),
    (across * Math.sin(a) + down * Math.cos(a)) / (height / 2),
  );
}

const soft = (p: number) => p * p * (3 - 2 * p);

/** What the movement does on a frame; null: no movement there. */
export function movementAt(
  cues: readonly CameraMovementCue[],
  frame: number,
  size: { width: number; height: number },
): MovementMove | null {
  const cue = cues.find((c) => frame >= c.from && frame < c.from + c.frames);
  if (!cue) return null;
  const since = frame - cue.from;
  const p = cue.frames > 1 ? since / (cue.frames - 1) : 1;
  const second = since / EDIT_FPS;
  /** From 0 to 1: how much of it there is, where no cut hides that it starts or stops. */
  const much =
    (cue.late ? soft(Math.min(1, since / SETTLE)) : 1) *
    (cue.settles ? soft(Math.min(1, (cue.frames - 1 - since) / SETTLE)) : 1);
  const opening = Math.min(1, since / (Math.min(OPENING, cue.frames) - 1));
  const still = { zoom: 0, x: 0, y: 0, rotate: 0 };
  const done = (move: Partial<typeof still>): MovementMove => {
    const all = { ...still, ...move };
    const whole = {
      zoom: all.zoom * much,
      x: all.x * much,
      y: all.y * much,
      rotate: all.rotate * much,
    };
    return { ...whole, scale: movementScale(whole, size) };
  };
  switch (cue.kind) {
    case "push":
      return done({ zoom: cue.reach * soft(p) });
    case "pull":
      return done({ zoom: cue.reach * (1 - opening) ** 2.2 });
    case "steps": {
      const step = Math.min(2, Math.floor(p * 3));
      const into = Math.min(1, (since - (step * (cue.frames - 1)) / 3) / 3);
      return done({ zoom: (cue.reach / 2) * (step === 0 ? 0 : step - 1 + Math.max(0, into)) });
    }
    case "pan":
      return done({ x: cue.side * 0.06 * (1 - 2 * p) });
    case "handheld":
      return done({
        x: 0.009 * Math.sin(second * 2.3) + 0.004 * Math.sin(second * 5.9 + 1),
        y: 0.006 * Math.sin(second * 2.9 + 2) + 0.003 * Math.sin(second * 6.7),
        rotate: 0.6 * Math.sin(second * 1.7 + 0.5) + 0.2 * Math.sin(second * 4.3),
      });
    case "tilt":
      return done({ rotate: cue.side * 5 * (1 - opening) ** 1.6 });
  }
}

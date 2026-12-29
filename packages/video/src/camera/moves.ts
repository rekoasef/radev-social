// The camera the AI decides (ADR 0053, D3): on which word it moves, how close, towards what, how it
// gets there and why. The code draws it and only stops what would break the picture: a face too
// close, a big word without room, an edge of the recording. Without decisions it stays still. No I/O.
import { z } from "zod";
import type { Transcript } from "../transcript";
import { type CutPiece, wordFrame } from "./cut";
import { type FaceSample, smoothTrack } from "./face-track";
import { type CameraMovementCue, cameraMovements } from "./movements";
import { type CameraFace, type CameraShot, cappedShots, faceInFrame, TALLEST_FACE } from "./shots";

export const CAMERA_MOVES_MAX = 30;
export const CAMERA_ZOOM_MAX = 2;

export const cameraArriveSchema = z.enum(["cut", "snap", "glide", "slow"]);
export type CameraArrive = z.infer<typeof cameraArriveSchema>;
export const CAMERA_ARRIVE_LABELS: Record<CameraArrive, string> = {
  cut: "De golpe",
  snap: "Rápido",
  glide: "Suave",
  slow: "De a poco",
};

export const cameraFeelSchema = z.enum(["still", "handheld", "pan", "tilt"]);
export type CameraFeel = z.infer<typeof cameraFeelSchema>;
export const CAMERA_FEEL_LABELS: Record<CameraFeel, string> = {
  still: "Quieta",
  handheld: "En mano",
  pan: "Paneo",
  tilt: "Inclinada",
};

export const cameraMoveSchema = z.object({
  /** The word where it starts; it holds until the next decision. */
  at: z.number().int().min(0),
  /** How close: 1 is as it was filmed. */
  zoom: z.number().min(1).max(CAMERA_ZOOM_MAX),
  arrive: cameraArriveSchema,
  /** `slow`: the word where it finishes arriving; null: the end of its piece. */
  until: z.number().int().min(0).nullable(),
  /** What it looks at, from 0 to 1 of the recording; null: the face. */
  point: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable(),
  feel: cameraFeelSchema,
  /** For the operator. */
  why: z.string().trim().max(240),
});
export type CameraMove = z.infer<typeof cameraMoveSchema>;

/** In frames. `slow` depends on the words. */
const ARRIVES = { cut: 0, snap: 6, glide: 18 } as const;

type Span = { from: number; frames: number };
/** Closer than this, a big word has no room above the head. */
export const ROOMY_ZOOM = 1.06;

/** The decisions as shots, each one on its frame. One over a word that went out is left out. */
export function moveShots(
  moves: readonly CameraMove[],
  transcript: Transcript,
  pieces: readonly CutPiece[],
  scene: {
    faceHeight?: (frame: number) => number | null;
    /** A point of the recording on screen at a frame, in the frame of the video. */
    pointAt?: (point: { x: number; y: number }, frame: number) => CameraFace | null;
    /** Where another recording comes in after a frame: what was looked at is not there. */
    changeAfter?: (frame: number) => number;
  } = {},
): CameraShot[] {
  const end = pieces.reduce((last, p) => Math.max(last, p.from + p.frames), 0);
  const placed = moves
    .flatMap((move) => {
      const piece = pieces.find((p) => move.at >= p.first && move.at <= p.last);
      // On the first word of a piece it goes with the cut, not a few frames later.
      const at =
        piece?.first === move.at ? piece.from : wordFrame(transcript, pieces, move.at, "start");
      return piece && at !== null ? [{ move, piece, at }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .filter((p, i, all) => all[i + 1]?.at !== p.at);
  const shots: CameraShot[] = placed[0]?.at === 0 ? [] : [{ at: 0, zoom: 1, soft: false, over: 0 }];
  for (const [i, { move, piece, at }] of placed.entries()) {
    const next = placed[i + 1]?.at ?? end;
    const arrives =
      move.arrive === "slow"
        ? ((move.until === null ? null : wordFrame(transcript, pieces, move.until, "end")) ??
            piece.from + piece.frames) - at
        : ARRIVES[move.arrive];
    const over = Math.min(
      Math.max(0, next - at),
      move.arrive === "slow" ? Math.max(ARRIVES.glide, arrives) : arrives,
    );
    const point = move.point ? (scene.pointAt?.(move.point, at) ?? null) : null;
    shots.push({
      at,
      zoom: move.zoom,
      soft: move.arrive !== "cut",
      over,
      feel: move.feel,
      ...(point ? { point } : {}),
    });
    const change = point ? scene.changeAfter?.(at) : undefined;
    if (change !== undefined && change < next) {
      shots.push({ at: change, zoom: move.zoom, soft: false, over: 0, feel: move.feel });
    }
  }
  return cappedShots(shots, end, scene.faceHeight);
}

/** The pulse of each decision, for as long as it holds. */
export function moveFeels(
  shots: readonly CameraShot[],
  still: readonly Span[],
  talk: number,
): CameraMovementCue[] {
  return shots.flatMap((shot, i) => {
    if (!shot.feel || shot.feel === "still") return [];
    const next = shots[i + 1];
    const to = next?.at ?? talk;
    return cameraMovements({
      kind: shot.feel,
      style: "lively",
      pieces: [{ from: shot.at, frames: to - shot.at }],
      shots: [shot],
      still,
    }).map((cue) => ({
      ...cue,
      side: i % 2 ? (-1 as const) : (1 as const),
      // Only a cut hides that it starts or stops.
      late: cue.late || shot.soft,
      settles: cue.settles || (next?.soft ?? false),
    }));
  });
}

/**
 * `encuadre.txt`: how close the camera can get in each stretch before the face is too big, so that
 * the AI does not ask for what will not be drawn. Null: nobody looked for the face.
 */
export function cameraRoomText(
  transcript: Transcript,
  recordings: readonly {
    from: number;
    width: number;
    height: number;
    faces: readonly FaceSample[] | null;
  }[],
  frame: { width: number; height: number },
): string | null {
  if (!recordings.some((r) => r.faces?.length)) return null;
  const tracks = recordings.map((r) => ({
    from: r.from,
    faces: smoothTrack(r.faces ?? []).map((s) => ({
      at: s.at + r.from,
      h: faceInFrame(s, r, frame)?.h ?? s.h,
    })),
  }));
  return transcript.phrases
    .filter((p) => p.words.length > 0)
    .map((phrase, i) => {
      const track = tracks.filter((t) => t.from <= phrase.start + 0.01).at(-1);
      const seen = track?.faces.filter((f) => f.at >= phrase.start && f.at <= phrase.end) ?? [];
      if (seen.length === 0) return `Tramo ${i + 1}: no se ve la cara`;
      const most = Math.max(1, TALLEST_FACE / Math.max(...seen.map((f) => f.h)));
      return `Tramo ${i + 1}: zoom hasta ${Math.min(CAMERA_ZOOM_MAX, Math.floor(most * 100) / 100)}`;
    })
    .join("\n");
}

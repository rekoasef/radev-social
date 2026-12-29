// How the camera moves in an on-camera video (ADR 0037, C4a), worked out by code from the cut: closer
// or farther on every cut of the person (it hides the jump), in on the strong words, and how each
// filler take comes in. Values from the real test (spikes/video-camera), which the operator liked.
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import { type CutCover, type CutPiece, wordFrame } from "./cut";
import { strongWords } from "./plan";
import { CAMERA_MOVES, type CameraStyle } from "./style";

/** Where the face is in the recording, from 0 to 1 across and down; `h`: its height, if known. */
export type CameraFace = { x: number; y: number; h?: number };

/** Until the operator marks it: centered, in the upper part, where a face usually is. */
export const DEFAULT_FACE: CameraFace = { x: 0.5, y: 0.38 };

/** How close the camera is on the cuts: one farther, the next closer. */
export const CAMERA_FAR = CAMERA_MOVES.lively.far;
export const CAMERA_NEAR = CAMERA_MOVES.lively.near;
/** A strong word too close to the start of its piece is already a cut: no move. */
const STRONG_AFTER = 0.7 * EDIT_FPS;

/**
 * The least time between two moves that are noticed. Alternating on every cut and moving in on every
 * strong word went in and out every 1 to 3 s in a real recording (2026-12-28, ADR 0053).
 */
export const CAMERA_HOLD = 3.5 * EDIT_FPS;
/** On a cut before that, only this part of the difference between far and near: it hides the jump. */
const NUDGE = 0.25;
/** The tallest a face gets, in parts of the frame: somebody already close is not brought closer. */
export const TALLEST_FACE = 0.38;

/** From a frame on, how close the camera is; `soft`: it moves there instead of cutting. */
export type CameraShot = {
  at: number;
  zoom: number;
  soft: boolean;
  /** Decided by the AI (ADR 0053, D3): the frames it takes to arrive. Then it holds, with no drift. */
  over?: number;
  /** What it looks at instead of the face, in the frame of the video. */
  point?: { x: number; y: number };
  /** Its pulse while it holds. */
  feel?: "still" | "handheld" | "pan" | "tilt";
};

/**
 * The camera on the person: closer or farther on a cut, and in on a strong word that is not under a
 * filler take, with time between one move and the next. `faceHeight`: how tall the face is on a
 * frame, in parts of the frame's height, if it is known.
 */
export function cameraShots(
  plan: Parameters<typeof strongWords>[0],
  transcript: Transcript,
  pieces: readonly CutPiece[],
  covers: readonly Pick<CutCover, "from" | "frames">[],
  style: CameraStyle = "lively",
  faceHeight: (frame: number) => number | null = () => null,
): CameraShot[] {
  const { far, near, strong: step, most } = CAMERA_MOVES[style];
  const hidden = (frame: number) =>
    covers.some((c) => frame >= c.from && frame < c.from + c.frames);
  const strong = [...strongWords(plan, transcript)];
  const shots: CameraShot[] = [];
  let zoom = far;
  let close = false;
  let nudged = false;
  /** The last move that was noticed. */
  let moved = -CAMERA_HOLD;
  for (const [i, piece] of pieces.entries()) {
    if (i > 0) {
      if (piece.from - moved >= CAMERA_HOLD) {
        close = !close;
        nudged = false;
        moved = piece.from;
        zoom = close ? near : far;
      } else {
        zoom += (nudged ? -1 : 1) * (near - far) * NUDGE;
        nudged = !nudged;
      }
    }
    shots.push({ at: piece.from, zoom, soft: false });
    const moves = strong
      .filter((id) => id >= piece.first && id <= piece.last)
      .map((id) => wordFrame(transcript, pieces, id, "start"))
      .filter((f): f is number => f !== null && f - piece.from > STRONG_AFTER && !hidden(f))
      .sort((a, b) => a - b);
    for (const at of moves) {
      if (at - moved < CAMERA_HOLD) continue;
      moved = at;
      zoom = Math.min(most, zoom + step);
      shots.push({ at, zoom, soft: true });
    }
  }
  const end = pieces.reduce((last, p) => Math.max(last, p.from + p.frames), 0);
  return cappedShots(shots, end, faceHeight);
}

/** No shot brings the face closer than it can go. */
export function cappedShots(
  shots: readonly CameraShot[],
  end: number,
  faceHeight: (frame: number) => number | null = () => null,
): CameraShot[] {
  return shots.map((shot, i) => {
    let tallest = 0;
    for (let f = shot.at; f < (shots[i + 1]?.at ?? end); f += 3) {
      tallest = Math.max(tallest, faceHeight(f) ?? 0);
    }
    return tallest > 0
      ? { ...shot, zoom: Math.max(1, Math.min(shot.zoom, TALLEST_FACE / tallest)) }
      : shot;
  });
}

/** From 0 to 1: how much of a decided shot has arrived. */
function arrived(shot: CameraShot, frame: number): number {
  const p = shot.over ? Math.min(1, Math.max(0, (frame - shot.at) / shot.over)) : 1;
  return p * p * (3 - 2 * p);
}

/** How close the camera is at a frame (with the move of a strong word and a slow drift). */
export function zoomAt(shots: readonly CameraShot[], frame: number, arrive: number): number {
  let index = -1;
  for (const [i, shot] of shots.entries()) if (shot.at <= frame) index = i;
  const shot = shots[index];
  if (!shot) return 1;
  const since = frame - shot.at;
  if (shot.over !== undefined) {
    const p = arrived(shot, frame);
    if (p >= 1 || index === 0) return shot.zoom;
    // From where the one before really was: it may not have finished arriving.
    const from = zoomAt(shots.slice(0, index), shot.at, 1);
    return from + (shot.zoom - from) * p;
  }
  const before = shots[index - 1]?.zoom ?? shot.zoom;
  const moved = shot.soft ? before + (shot.zoom - before) * arrive : shot.zoom;
  return moved + (since / EDIT_FPS) * 0.018;
}

/**
 * How a filler take comes in: from the side after the person, a small zoom after another take, a
 * flash after a jump inside the same take, or nothing when it goes on where the take was. `cut`: a
 * plain cut, as every take in the sober style (C9).
 */
export type CoverEnter = "whip" | "zoom" | "flash" | "cut" | "none";

/** Going back to the person for less than this between two takes reads as a mistake. */
const CHAINED = EDIT_FPS;
/** A moment that starts this close to where the take was goes on without a jump (seconds). */
const CONTINUOUS = 0.3;

export function coverEntrances(
  covers: readonly (Pick<CutCover, "from" | "frames" | "clipFrom"> & { asset: string })[],
): CoverEnter[] {
  return covers.map((cover, i) => {
    const previous = covers[i - 1];
    if (!previous || cover.from - (previous.from + previous.frames) >= CHAINED) return "whip";
    if (previous.asset !== cover.asset) return "zoom";
    const where = previous.clipFrom + previous.frames / EDIT_FPS;
    return Math.abs(cover.clipFrom - where) < CONTINUOUS ? "none" : "flash";
  });
}

/**
 * The face in the frame of the video (from 0 to 1), for a recording that fills it (cropped in the
 * middle). Null if it does not fill it: there the camera does not move.
 */
export function faceInFrame(
  face: CameraFace,
  video: { width: number; height: number },
  frame: { width: number; height: number },
): CameraFace | null {
  if (video.width <= 0 || video.height <= 0) return null;
  const scale = Math.max(frame.width / video.width, frame.height / video.height);
  const x = (frame.width - video.width * scale) / 2 + face.x * video.width * scale;
  const y = (frame.height - video.height * scale) / 2 + face.y * video.height * scale;
  return {
    x: x / frame.width,
    y: y / frame.height,
    ...(face.h === undefined ? {} : { h: (face.h * video.height * scale) / frame.height }),
  };
}

/** The other way: a point of the frame, marked by the operator, in the recording. */
export function faceInVideo(
  point: CameraFace,
  video: { width: number; height: number },
  frame: { width: number; height: number },
): CameraFace {
  if (video.width <= 0 || video.height <= 0) return DEFAULT_FACE;
  const scale = Math.max(frame.width / video.width, frame.height / video.height);
  const x =
    (point.x * frame.width - (frame.width - video.width * scale) / 2) / (video.width * scale);
  const y =
    (point.y * frame.height - (frame.height - video.height * scale) / 2) / (video.height * scale);
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { x: clamp(x), y: clamp(y) };
}

/** Where the face goes in the frame when the camera is close: a bit above the middle. */
export const FACE_LINE = 0.37;

/**
 * The move of the person's picture at a zoom (`translate` then `scale`, from the top left corner),
 * keeping the face on its line and never showing an edge.
 */
export function personMove(
  face: CameraFace,
  zoom: number,
  frame: { width: number; height: number },
): { x: number; y: number } {
  const { width, height } = frame;
  const x = Math.min(0, Math.max(width * (1 - zoom), width / 2 - face.x * width * zoom));
  const y = Math.min(0, Math.max(height * (1 - zoom), height * FACE_LINE - face.y * height * zoom));
  return { x, y };
}

/** The least air between the face and the edge when the camera looks at something else. */
const FACE_AIR = 0.04;

/** The same, looking at a point: in the middle, as long as the whole face stays in the frame. */
function pointMove(
  point: { x: number; y: number },
  face: CameraFace,
  zoom: number,
  frame: { width: number; height: number },
): { x: number; y: number } {
  const { width, height } = frame;
  const tall = (face.h ?? 0.2) * height * zoom;
  const place = (whole: number, point: number, face: number, size: number) => {
    const half = size / 2 + FACE_AIR * whole;
    const at = face * whole * zoom;
    const wanted = whole / 2 - point * whole * zoom;
    const inside = Math.min(whole - half - at, Math.max(half - at, wanted));
    return Math.min(0, Math.max(whole * (1 - zoom), inside));
  };
  return {
    x: place(width, point.x, face.x, tall * 0.75),
    y: place(height, point.y, face.y, tall),
  };
}

/** The move of the picture at a frame: on the face, or on what the shot looks at, and in between. */
export function cameraMove(
  shots: readonly CameraShot[],
  at: number,
  face: CameraFace,
  zoom: number,
  frame: { width: number; height: number },
): { x: number; y: number } {
  const on = (shot: CameraShot | undefined) =>
    shot?.point ? pointMove(shot.point, face, zoom, frame) : personMove(face, zoom, frame);
  const index = shots.findLastIndex((s) => s.at <= at);
  const shot = shots[index];
  const now = on(shot);
  const before = shots[index - 1];
  if (!shot || !before || (!shot.point && !before.point)) return now;
  const p = arrived(shot, at);
  const from = on(before);
  return { x: from.x + (now.x - from.x) * p, y: from.y + (now.y - from.y) * p };
}

// The split screen of an on-camera video (ADR 0037, C8): the take on one side and the person, still
// talking, on the other. Standing, the take goes above, as wide as it was filmed; lying down, each
// has half. No I/O.
import type { EditFormat } from "@radev/core";
import type { CameraFace } from "./shots";

/** A part of the frame, from 0 to 1 of it. */
export type Region = { x: number; y: number; width: number; height: number };

/** The height of a 16:9 take over the whole width of a 9:16 frame. */
const ABOVE = (9 / 16) ** 2;

export const SPLIT: Record<EditFormat, { take: Region; person: Region }> = {
  "9x16": {
    take: { x: 0, y: 0, width: 1, height: ABOVE },
    person: { x: 0, y: ABOVE, width: 1, height: 1 - ABOVE },
  },
  "16x9": {
    take: { x: 0, y: 0, width: 0.5, height: 1 },
    person: { x: 0.5, y: 0, width: 0.5, height: 1 },
  },
};

/** How much of the camera's move is left: there is less room, and the take is what moves. */
const CALMER = 0.2;
export const splitZoom = (zoom: number) => 1 + (Math.max(1, zoom) - 1) * CALMER;

/** Where the face goes down its part: a bit above the middle. */
const FACE_LINE = 0.4;

/**
 * The move of the person's picture (as big as the whole frame, then `zoom`) inside its part, from
 * the part's corner: the face centered across and on its line, without showing an edge.
 */
export function splitMove(
  face: CameraFace,
  zoom: number,
  frame: { width: number; height: number },
  region: Region,
): { x: number; y: number } {
  const place = (whole: number, part: number, face: number, line: number) =>
    Math.min(0, Math.max(whole * part - whole * zoom, whole * part * line - face * whole * zoom));
  return {
    x: place(frame.width, region.width, face.x, 0.5),
    y: place(frame.height, region.height, face.y, FACE_LINE),
  };
}

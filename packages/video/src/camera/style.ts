// The styles of an on-camera video (ADR 0037, C9), chosen by the operator: `lively`, the one of
// always; `energetic`, the same with strong effects (ADR 0049); and `sober`: the camera almost still, small white captions, takes that cut in, and the
// logo beside the face for a moment. No I/O.
import { z } from "zod";
import type { CameraFace } from "./shots";

export const cameraStyleSchema = z.enum(["lively", "energetic", "sober"]);
export type CameraStyle = z.infer<typeof cameraStyleSchema>;

/** How the panel names them, and what the AI reads to choose one (ADR 0052). */
export const CAMERA_STYLE_LABELS: Record<CameraStyle, { name: string; hint: string }> = {
  lively: {
    name: "Con movimiento",
    hint: "Acercamientos marcados, tomas que entran de costado y la palabra que se dice, en color.",
  },
  energetic: {
    name: "Con energía",
    hint: "Golpes de zoom, barridos entre cortes, un temblor corto y luces. Pocos, para que se noten.",
  },
  sober: {
    name: "Sobrio",
    hint: "Cámara casi quieta, subtítulos chicos, cortes secos y el logo un momento al lado de la cara.",
  },
};

/** How the camera moves: far and near on the cuts, how much a strong word adds, and the most. */
export const CAMERA_MOVES: Record<
  CameraStyle,
  { far: number; near: number; strong: number; most: number }
> = {
  lively: { far: 1.35, near: 1.75, strong: 0.22, most: 2 },
  energetic: { far: 1.3, near: 1.8, strong: 0.26, most: 2.1 },
  sober: { far: 1, near: 1.15, strong: 0.06, most: 1.25 },
};

/** How long the logo stays beside the face, in seconds. */
export const CAMERA_LOGO_SECONDS = 2;

/** On a short side of 1080: half a head, the air next to it, the edge, and the logo's box. */
export const HEAD = 200;
const EDGE = 50;
const LOGO = { width: 340, height: 260 } as const;

/**
 * Where the logo goes: at the height of the eyes, on the side of the face with more room (`side`,
 * decided once so that it does not jump), as wide as fits. `face` and `zoom`, on the frame as the
 * camera has it on that moment.
 */
export function logoPlace(
  face: { x: number; y: number },
  zoom: number,
  side: "left" | "right",
  frame: { width: number; height: number },
): { left: number; top: number; width: number; height: number } {
  const unit = Math.min(frame.width, frame.height) / 1080;
  const head = HEAD * unit * zoom;
  const room = (side === "right" ? frame.width - face.x : face.x) - head - EDGE * unit;
  const width = Math.max(0, Math.min(LOGO.width * unit, room));
  const height = LOGO.height * unit;
  return {
    left: side === "right" ? face.x + head : face.x - head - width,
    top: Math.max(EDGE * unit, face.y - 40 * unit - height / 2),
    width,
    height,
  };
}

export const logoSide = (face: CameraFace): "left" | "right" => (face.x > 0.5 ? "left" : "right");

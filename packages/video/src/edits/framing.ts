import type { EditAssetKind, EditFormat } from "@radev/core";
import type { EditPlanScene } from "./plan";
import { seekArgs } from "./prepare";

// Cómo entra cada toma en el cuadro del video y qué cuadros mira la IA (ADR 0037). Lo usan la
// composición, el worker (los cuadros del control) y el panel: tienen que coincidir, porque el
// control mira lo mismo que va a ver el público.

export const EDIT_SIZE = {
  "9x16": { width: 1080, height: 1920 },
  "16x9": { width: 1920, height: 1080 },
} as const satisfies Record<EditFormat, { width: number; height: number }>;

export const EDIT_FPS = 30;

/**
 * `cover`: la toma llena el cuadro y se recorta al centro. `fit`: entera sobre una copia
 * desenfocada. En vertical siempre cubre (la prueba de la casa: las aéreas horizontales recortadas
 * gustaron). En horizontal, cubre solo si se ve al menos el 60 % de la toma: una vertical o una
 * foto cuadrada van enteras.
 */
export type EditFraming = "cover" | "fit";

const MIN_VISIBLE = 0.6;

export function editFraming(format: EditFormat, width: number, height: number): EditFraming {
  if (format === "9x16" || width <= 0 || height <= 0) return "cover";
  const { width: W, height: H } = EDIT_SIZE[format];
  const source = width / height;
  const target = W / H;
  return Math.min(source / target, target / source) >= MIN_VISIBLE ? "cover" : "fit";
}

/** Cómo entra la toma de una escena: lo que eligió el operador en el editor o, si no, `editFraming`. */
export function sceneFraming(
  format: EditFormat,
  scene: Pick<EditPlanScene, "framing">,
  width: number,
  height: number,
): EditFraming {
  const chosen = scene.framing ?? "auto";
  return chosen === "auto" ? editFraming(format, width, height) : chosen;
}

/** Los segundos de la toma que mira el control en una escena: de 3 a 8, repartidos en el tramo. */
export function checkFrameTimes(
  scene: Pick<EditPlanScene, "from" | "seconds" | "speed">,
  kind: EditAssetKind,
): number[] {
  if (kind !== "video") return [0];
  const span = scene.seconds * (scene.speed ?? 1);
  const count = Math.min(8, Math.max(3, Math.ceil(scene.seconds * 2)));
  return Array.from(
    { length: count },
    (_, k) => Math.round((scene.from + (span * (k + 0.5)) / count) * 100) / 100,
  );
}

/**
 * Un cuadro del control: lo que se ve en el video (el recorte, del centro o por donde lo movió el
 * operador, o la toma entera).
 */
export function checkFrameArgs(
  input: string,
  at: number,
  output: string,
  format: EditFormat,
  framing: EditFraming,
  position: { x: number; y: number } = { x: 0.5, y: 0.5 },
): string[] {
  const { width: W, height: H } = EDIT_SIZE[format];
  const w = `min(iw,ih*${W}/${H})`;
  const h = `min(ih,iw*${H}/${W})`;
  const crop =
    framing === "cover"
      ? [`crop='${w}':'${h}':'(iw-${w})*${position.x}':'(ih-${h})*${position.y}'`]
      : [];
  const filters = [...crop, "scale=384:384:force_original_aspect_ratio=decrease"];
  return [
    "-v",
    "error",
    "-y",
    ...seekArgs(at),
    "-i",
    input,
    "-frames:v",
    "1",
    "-vf",
    filters.join(","),
    "-q:v",
    "4",
    output,
  ];
}

/**
 * Los cuadros que mira la IA para armar el plan, como mucho `max`: con mucho material, cada toma
 * conserva una parte pareja de los suyos (al menos 2), repartidos a lo largo de la toma.
 */
export function pickPlanFrames<T>(
  assets: readonly { ref: string; frames: readonly T[] }[],
  max: number,
): { ref: string; frames: T[] }[] {
  const total = assets.reduce((sum, asset) => sum + asset.frames.length, 0);
  if (total <= max) return assets.map((asset) => ({ ref: asset.ref, frames: [...asset.frames] }));
  return assets.map((asset) => {
    const n = asset.frames.length;
    const keep = Math.min(n, Math.max(2, Math.floor((max * n) / total)));
    const step = n / keep;
    const frames = Array.from({ length: keep }, (_, i) => asset.frames[Math.floor(i * step)]);
    return { ref: asset.ref, frames: frames.filter((f): f is T => f !== undefined) };
  });
}

/** El cuadro guardado más cercano a un segundo de la toma (la miniatura de una escena). */
export function nearestFrame<T extends { at: number }>(
  frames: readonly T[],
  at: number,
): T | undefined {
  let best: T | undefined;
  for (const frame of frames) {
    if (!best || Math.abs(frame.at - at) < Math.abs(best.at - at)) best = frame;
  }
  return best;
}

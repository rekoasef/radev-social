import type { EditFormat } from "@radev/core";
import { z } from "zod";
import type { VideoProbe } from "../render-doc";
import { EDIT_FPS, EDIT_SIZE } from "./framing";

// El video exportado de una edición (ADR 0037, E7): un MP4 por edición, que se mira, se aprueba y se
// descarga. Lo renderiza el worker con la misma composición que el reproductor del panel.

/** Donde queda el video final, dentro de la carpeta de la edición: lo único que no se borra. */
export const EDIT_RENDER_FILE = "render/video.mp4";
/** Lo que se conserva al borrar los originales (7 días después de aprobar). */
export const EDIT_KEPT_FOLDER = "render";

export const editRenderDocSchema = z.object({
  /** Relativo a la carpeta de la edición. */
  file: z.string().min(1),
  seconds: z.number().positive(),
  bytes: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  renderMs: z.number().int().min(0),
  /** La versión del plan y de la voz que se renderizaron. */
  planVersion: z.number().int().min(1),
  voiceVersion: z.number().int().min(1).nullable(),
  /** The «antes y después», if it was asked for; `problem`: it could not be made (the video is fine). */
  beforeAfter: z
    .union([
      z.object({ file: z.string().min(1), bytes: z.number().int().positive() }),
      z.object({ problem: z.string().min(1) }),
    ])
    .optional(),
});
export type EditRenderDoc = z.infer<typeof editRenderDocSchema>;

/**
 * El control del MP4 (vacío = bien): que dure lo que el plan (con un cuadro y pico de margen por la
 * normalización del audio), que mida lo del formato y que no pese tan poco que parezca vacío.
 */
export function checkEditRender(format: EditFormat, probe: VideoProbe, frames: number): string[] {
  const errors: string[] = [];
  const expected = frames / EDIT_FPS;
  if (Math.abs(probe.seconds - expected) > 0.25) {
    errors.push(`dura ${probe.seconds.toFixed(2)} s y el corte ${expected.toFixed(2)} s`);
  }
  const size = EDIT_SIZE[format];
  if (probe.width !== size.width || probe.height !== size.height) {
    errors.push(
      `mide ${probe.width}×${probe.height} y el formato pide ${size.width}×${size.height}`,
    );
  }
  if (probe.bytes < expected * 100_000) {
    errors.push(`pesa ${probe.bytes} bytes: parece vacío o cortado`);
  }
  return errors;
}

/** ffmpeg: el audio a −14 LUFS (como YouTube y las redes) sin tocar la imagen, listo para la web. */
export function editLoudnessArgs(input: string, output: string): string[] {
  return [
    "-v",
    "error",
    "-y",
    "-i",
    input,
    "-c:v",
    "copy",
    "-af",
    "loudnorm=I=-14:TP=-1.5:LRA=11",
    "-ar",
    "48000",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    output,
  ];
}

/** El nombre del archivo que se descarga: el de la edición, sin acentos ni signos. */
export function editDownloadName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "video"}.mp4`;
}

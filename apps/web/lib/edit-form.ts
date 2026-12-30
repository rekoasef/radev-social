import {
  EDIT_BRIEF_MAX,
  EDIT_FACTS_MAX,
  EDIT_FORMATS,
  EDIT_KINDS,
  EDIT_NAME_MAX,
  EDIT_UPLOAD_ZONES,
  EDIT_VOICE_SOURCES,
} from "@radev/core";
import { z } from "zod";

// What «Editar mi material» accepts (ADR 0037).

export const BRIEF_MIN = 10;

export const newEditSchema = z.object({
  kind: z.enum(EDIT_KINDS, "Elegí si es por tomas o a cámara."),
  name: z
    .string()
    .trim()
    .min(2, "Ponele un nombre (al menos 2 letras).")
    .max(EDIT_NAME_MAX, `El nombre puede tener hasta ${EDIT_NAME_MAX} caracteres.`),
  brief: z
    .string()
    .trim()
    .min(BRIEF_MIN, `Contá qué querés en al menos ${BRIEF_MIN} caracteres.`)
    .max(EDIT_BRIEF_MAX, `El pedido puede tener hasta ${EDIT_BRIEF_MAX} caracteres.`),
  facts: z
    .string()
    .trim()
    .max(EDIT_FACTS_MAX, `Los datos pueden tener hasta ${EDIT_FACTS_MAX} caracteres.`),
  format: z.enum(EDIT_FORMATS, "Elegí vertical u horizontal."),
  voiceSource: z.enum(EDIT_VOICE_SOURCES, "Elegí la voz."),
  /** Empty: no brand (a neutral style). */
  brandId: z.union([z.literal(""), z.uuid("Esa marca no existe.")]),
  /** The ElevenLabs voice; empty when the voice is the operator's audio or none. */
  voiceId: z.union([z.literal(""), z.uuid("Elegí una voz.")]),
});

/** The start of an upload: which zone, the file's name and size. */
export const uploadStartSchema = z.object({
  zone: z.enum(EDIT_UPLOAD_ZONES),
  name: z.string().min(1).max(400),
  size: z.number().int().positive(),
  /** What is seen in it, if it is uploaded from the editor to be shown. */
  shows: z.string().trim().max(200).optional(),
});

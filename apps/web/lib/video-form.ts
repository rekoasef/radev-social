import {
  DEFAULT_FORMAT_CHOICE,
  VIDEO_FORMAT_CHOICES,
  VIDEO_FORMS,
  VIDEO_IDEA_FOCUS_MAX,
  VIDEO_IDEA_MODES,
  VIDEO_LENGTHS,
  VIDEO_STYLES,
} from "@radev/core";
import { z } from "zod";

// What "Nuevo video" accepts.

export const TOPIC_MIN = 10;
export const TOPIC_MAX = 400;

/** A topic marked as done by hand: a name is enough ("Tutankamón"). */
export const doneTopicSchema = z
  .string()
  .trim()
  .min(3, "Escribí al menos 3 caracteres.")
  .max(TOPIC_MAX, `El tema puede tener hasta ${TOPIC_MAX} caracteres.`);

export const newVideoSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(TOPIC_MIN, `Contá el tema en al menos ${TOPIC_MIN} caracteres.`)
    .max(TOPIC_MAX, `El tema puede tener hasta ${TOPIC_MAX} caracteres.`),
  /** Empty: no brand (the stories channel). */
  brandId: z.union([z.literal(""), z.uuid("Esa marca no existe.")]),
  voiceId: z.uuid("Elegí una voz."),
  /** Empty: automatic, the Script office picks it (ADR 0030). */
  form: z.union([z.literal(""), z.enum(VIDEO_FORMS, "Esa forma de contar no existe.")]),
  /** Short or long (ADR 0034). A long video has no form of telling. */
  length: z.enum(VIDEO_LENGTHS, "Elegí corto o largo.").default("short"),
  /** Only the Short, only 16:9 or both (ADR 0039). A long video is only 16:9 anyway. */
  formats: z.enum(VIDEO_FORMAT_CHOICES, "Elegí un formato.").default(DEFAULT_FORMAT_CHOICE),
  /** The editing style (ADR 0040). The form brings the one that rotation gives. */
  style: z.enum(VIDEO_STYLES, "Ese estilo no existe.").optional(),
});

/** "Proponer ideas" and "Investigar temas". */
export const ideasRequestSchema = z.object({
  mode: z.enum(VIDEO_IDEA_MODES),
  brandId: z.union([z.literal(""), z.uuid("Esa marca no existe.")]),
  focus: z
    .string()
    .trim()
    .max(VIDEO_IDEA_FOCUS_MAX, `El enfoque puede tener hasta ${VIDEO_IDEA_FOCUS_MAX} caracteres.`),
});

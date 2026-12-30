import { z } from "zod";

/** Where what matters is in a take or a photo. */
export const focusSchema = z.enum(["left", "center", "right", "sides"]);

/** A still of a moment of the catalog: a card of the comparison (C6b) or a scene of the panel. */
export const cardPhotoSchema = z.object({
  moment: z.string().min(1),
  /** The take's short name. */
  asset: z.string().min(1),
  /** The second of the take that is shown (0 in a photo). */
  second: z.number().min(0),
  focus: focusSchema,
  shows: z.string(),
});
export type CameraCardPhoto = z.infer<typeof cardPhotoSchema>;

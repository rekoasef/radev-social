import { EDIT_ASSET_KINDS, EDIT_UPLOAD_ZONES } from "@radev/core";
import { z } from "zod";

// Where an edit's files go in MEDIA_DIR, and what the start of an upload leaves for its parts
// (ADR 0037).

/** The folder of an edit and its half-done uploads. */
export const editFolder = (editId: string) => `edits/${editId}`;
export const uploadPaths = (editId: string, uploadId: string) => ({
  meta: `${editFolder(editId)}/uploads/${uploadId}.json`,
  part: `${editFolder(editId)}/uploads/${uploadId}.part`,
});

/** What the start of an upload leaves for its parts and its end. */
export const uploadMetaSchema = z.object({
  zone: z.enum(EDIT_UPLOAD_ZONES),
  name: z.string(),
  size: z.number().int().positive(),
  kind: z.enum(EDIT_ASSET_KINDS),
  extension: z.string().regex(/^[a-z0-9]+$/),
  mime: z.string(),
  shows: z.string().optional(),
});
export type UploadMeta = z.infer<typeof uploadMetaSchema>;

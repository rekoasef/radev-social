import type { VideoDocumentKind } from "@radev/core";
import type { z } from "zod";
import { type OfficeContext, OfficeFailure } from "../office";

/** A document the office needs, parsed with its schema. Missing or malformed is a bug, not a retry. */
export async function readDocument<T>(
  ctx: OfficeContext,
  kind: VideoDocumentKind,
  schema: z.ZodType<T>,
): Promise<T> {
  const raw = await ctx.document(kind);
  if (raw === null) throw new OfficeFailure(`Falta el documento "${kind}" de este video.`, false);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new OfficeFailure(
      `El documento "${kind}" no cumple su formato: ${parsed.error.message}`,
      false,
    );
  }
  return parsed.data;
}

/** A JSON file of the video's media folder, or undefined when it is missing or broken. */
export async function readJson(ctx: OfficeContext, path: string): Promise<unknown> {
  const bytes = await ctx.files.read(path);
  if (!bytes) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

/**
 * A long video (ADR 0034) reaches an office that still only knows short ones: stop, saying so,
 * instead of making a short video out of it. Removed office by office as each one learns chapters.
 */
export function shortOnly(ctx: OfficeContext, office: string): void {
  if (ctx.video.length === "long") {
    throw new OfficeFailure(
      `${office} todavía no sabe hacer videos largos (ADR 0034, en programación). Descartá este video.`,
      false,
    );
  }
}

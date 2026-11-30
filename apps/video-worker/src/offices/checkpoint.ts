import { createHash } from "node:crypto";
import type { z } from "zod";
import type { OfficeContext } from "../office";
import { readJson } from "./util";

// A long video is made chapter by chapter (ADR 0034). Each chapter an office finishes is kept in
// `long/<name>.json` with a fingerprint of everything it was made from: if the office is cut (Claude's
// limit, an error, a restart) the next run goes on from there, and a chapter whose input did not
// change is not asked for again. Like the frames of the scenes, named by their content.

const fingerprint = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");

const path = (name: string) => `long/${name}.json`;

/** What was kept for `name`, if it was made from this same `input`. */
export async function loadCheckpoint<T>(
  ctx: OfficeContext,
  name: string,
  input: unknown,
  schema: z.ZodType<T>,
): Promise<T | undefined> {
  const saved = (await readJson(ctx, path(name))) as { key?: unknown; data?: unknown } | undefined;
  if (saved?.key !== fingerprint(input)) return undefined;
  const parsed = schema.safeParse(saved.data);
  return parsed.success ? parsed.data : undefined;
}

export async function saveCheckpoint(
  ctx: OfficeContext,
  name: string,
  input: unknown,
  data: unknown,
): Promise<void> {
  await ctx.files.write(
    path(name),
    new TextEncoder().encode(JSON.stringify({ key: fingerprint(input), data })),
  );
}

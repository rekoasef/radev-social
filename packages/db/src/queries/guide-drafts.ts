import type { GuideWork } from "@radev/core";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { Database } from "../client";
import { type GuideDraft, guideDrafts } from "../schema";
import type { VideoIdeaUsage } from "./video-ideas";

// «Redactar como regla» (ADR 0041, P2). queued → running → succeeded | failed. The answer is written
// by the same update that closes the request, so a repeated job changes nothing (rule 8). It never
// touches `guides`: the operator saves the text, or not.

const OPEN = ["queued", "running"] as const;

export async function createGuideDraft(
  db: Database,
  input: { work: GuideWork; brandId: string | null; request: string },
): Promise<GuideDraft> {
  const [draft] = await db.insert(guideDrafts).values(input).returning();
  if (!draft) throw new Error("No se pudo crear el pedido.");
  return draft;
}

export async function getGuideDraft(db: Database, id: string): Promise<GuideDraft | null> {
  const [draft] = await db.select().from(guideDrafts).where(eq(guideDrafts.id, id));
  return draft ?? null;
}

/** Marks it as running. Undefined when it is already closed: the job has nothing to do. */
export async function startGuideDraft(db: Database, id: string): Promise<GuideDraft | undefined> {
  const [draft] = await db
    .update(guideDrafts)
    .set({ status: "running" })
    .where(and(eq(guideDrafts.id, id), inArray(guideDrafts.status, [...OPEN])))
    .returning();
  return draft;
}

export type GuideDraftOutcome =
  | { ok: true; title: string; content: string }
  | { ok: false; error: string };

/** Closes an open request, with its text or its error, and what it spent. */
export async function finishGuideDraft(
  db: Database,
  id: string,
  outcome: GuideDraftOutcome,
  usage?: VideoIdeaUsage,
): Promise<void> {
  await db
    .update(guideDrafts)
    .set({
      ...(outcome.ok
        ? { status: "succeeded", title: outcome.title, content: outcome.content, error: null }
        : { status: "failed", error: outcome.error }),
      ...usage,
      finishedAt: new Date(),
    })
    .where(and(eq(guideDrafts.id, id), inArray(guideDrafts.status, [...OPEN])));
}

/** Tokens (and their API-equivalent cost) spent on drafts since a date, for the studio's total. */
export async function guideDraftTokens(
  db: Pick<Database, "select">,
  since: Date,
): Promise<{ input: number; output: number; costUsd: number }> {
  const [total] = await db
    .select({
      input: sql<number>`coalesce(sum(${guideDrafts.inputTokens}), 0)::int`,
      output: sql<number>`coalesce(sum(${guideDrafts.outputTokens}), 0)::int`,
      costUsd: sql<number>`coalesce(sum(${guideDrafts.costUsd}), 0)::float8`,
    })
    .from(guideDrafts)
    .where(gte(guideDrafts.createdAt, since));
  return { input: total?.input ?? 0, output: total?.output ?? 0, costUsd: total?.costUsd ?? 0 };
}

import {
  GUIDE_WORK_INFO,
  type GuideWork,
  guideProblem,
  MAX_ACTIVE_GUIDES,
  normalizeGuide,
  normalizeGuideTitle,
} from "@radev/core";
import { and, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { brands, type Guide, type GuideVersion, guides, guideVersions } from "../schema";
import type { Executor } from "./brand-assets";

// The operator's guides (ADR 0041). A guide's title, work and brand can change in place; its text
// only by adding a version, so a run can say which text it read.

/** A guide with its current text. */
export type GuideWithText = Guide & {
  version: number;
  content: string;
  /** When its current text was saved. */
  savedAt: Date;
  brandName: string | null;
};

export type GuideResult = { ok: true; guide: Guide } | { ok: false; error: string };

/** Every guide with its current text: by work, the ones for every brand first. */
export async function listGuides(db: Executor): Promise<GuideWithText[]> {
  const rows = await db
    .select({ guide: guides, brandName: brands.name })
    .from(guides)
    .leftJoin(brands, eq(brands.id, guides.brandId))
    .orderBy(guides.work, desc(isNull(guides.brandId)), guides.title);
  return withText(db, rows);
}

/** The guides a request of this work reads: active, for every brand or for this one. */
export async function activeGuidesFor(
  db: Executor,
  input: { work: GuideWork; brandId: string | null },
): Promise<GuideWithText[]> {
  const brand = input.brandId
    ? or(isNull(guides.brandId), eq(guides.brandId, input.brandId))
    : isNull(guides.brandId);
  const rows = await db
    .select({ guide: guides, brandName: brands.name })
    .from(guides)
    .leftJoin(brands, eq(brands.id, guides.brandId))
    .where(and(eq(guides.work, input.work), eq(guides.active, true), brand))
    .orderBy(desc(isNull(guides.brandId)), guides.createdAt);
  return withText(db, rows);
}

async function withText(
  db: Executor,
  rows: { guide: Guide; brandName: string | null }[],
): Promise<GuideWithText[]> {
  if (rows.length === 0) return [];
  const versions = await db
    .select()
    .from(guideVersions)
    .where(
      inArray(
        guideVersions.guideId,
        rows.map((r) => r.guide.id),
      ),
    )
    .orderBy(desc(guideVersions.version));
  const current = new Map<string, GuideVersion>();
  for (const v of versions) if (!current.has(v.guideId)) current.set(v.guideId, v);
  return rows.flatMap(({ guide, brandName }) => {
    const text = current.get(guide.id);
    return text
      ? [
          {
            ...guide,
            version: text.version,
            content: text.content,
            savedAt: text.createdAt,
            brandName,
          },
        ]
      : [];
  });
}

/** One guide with every version of its text, newest first. */
export async function getGuide(
  db: Executor,
  id: string,
): Promise<{ guide: GuideWithText; versions: GuideVersion[] } | null> {
  const rows = await db
    .select({ guide: guides, brandName: brands.name })
    .from(guides)
    .leftJoin(brands, eq(brands.id, guides.brandId))
    .where(eq(guides.id, id));
  const [guide] = await withText(db, rows);
  if (!guide) return null;
  const versions = await db
    .select()
    .from(guideVersions)
    .where(eq(guideVersions.guideId, id))
    .orderBy(desc(guideVersions.version));
  return { guide, versions };
}

export type GuideInput = {
  title: string;
  work: GuideWork;
  brandId: string | null;
  content: string;
};

/** A new guide, active, with its first version. */
export async function createGuide(db: Executor, input: GuideInput): Promise<GuideResult> {
  const problem = guideProblem(input);
  if (problem) return { ok: false, error: problem };
  return db.transaction(async (tx) => {
    const wrong = (await brandProblem(tx, input.brandId)) ?? (await tooMany(tx, input.work, null));
    if (wrong) return { ok: false, error: wrong } as const;
    const [guide] = await tx
      .insert(guides)
      .values({ title: normalizeGuideTitle(input.title), work: input.work, brandId: input.brandId })
      .returning();
    if (!guide) throw new Error("La guía no se creó.");
    await tx
      .insert(guideVersions)
      .values({ guideId: guide.id, version: 1, content: normalizeGuide(input.content) });
    return { ok: true, guide } as const;
  });
}

/**
 * Saves a guide: its title, work and brand in place, its text as a new version only if it
 * changed. The guide row is locked so two saves can't take the same number.
 */
export async function saveGuide(
  db: Executor,
  input: GuideInput & { id: string },
): Promise<GuideResult & { newVersion?: number }> {
  const problem = guideProblem(input);
  if (problem) return { ok: false, error: problem };
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(guides).where(eq(guides.id, input.id)).for("update");
    if (!old) return { ok: false, error: "Esa guía ya no existe." } as const;
    const wrong =
      (input.brandId !== old.brandId ? await brandProblem(tx, input.brandId) : null) ??
      (old.active && input.work !== old.work ? await tooMany(tx, input.work, old.id) : null);
    if (wrong) return { ok: false, error: wrong } as const;
    const [guide] = await tx
      .update(guides)
      .set({
        title: normalizeGuideTitle(input.title),
        work: input.work,
        brandId: input.brandId,
        updatedAt: new Date(),
      })
      .where(eq(guides.id, old.id))
      .returning();
    if (!guide) throw new Error("La guía no se guardó.");
    const content = normalizeGuide(input.content);
    const [latest] = await tx
      .select()
      .from(guideVersions)
      .where(eq(guideVersions.guideId, old.id))
      .orderBy(desc(guideVersions.version))
      .limit(1);
    if (latest?.content === content) return { ok: true, guide } as const;
    const version = (latest?.version ?? 0) + 1;
    await tx.insert(guideVersions).values({ guideId: old.id, version, content });
    return { ok: true, guide, newVersion: version } as const;
  });
}

/** Pauses a guide (no request reads it) or turns it on again. */
export async function setGuideActive(
  db: Executor,
  input: { id: string; active: boolean },
): Promise<GuideResult> {
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(guides).where(eq(guides.id, input.id)).for("update");
    if (!old) return { ok: false, error: "Esa guía ya no existe." } as const;
    if (input.active && !old.active) {
      const wrong = await tooMany(tx, old.work, old.id);
      if (wrong) return { ok: false, error: wrong } as const;
    }
    const [guide] = await tx
      .update(guides)
      .set({ active: input.active, updatedAt: new Date() })
      .where(eq(guides.id, old.id))
      .returning();
    if (!guide) throw new Error("La guía no se guardó.");
    return { ok: true, guide } as const;
  });
}

/** Deletes a guide and its versions. The runs that read it keep only its id. */
export async function deleteGuide(db: Executor, id: string): Promise<void> {
  await db.delete(guides).where(eq(guides.id, id));
}

async function brandProblem(db: Executor, brandId: string | null): Promise<string | null> {
  if (!brandId) return null;
  const [brand] = await db
    .select({ archivedAt: brands.archivedAt })
    .from(brands)
    .where(eq(brands.id, brandId));
  return brand && brand.archivedAt === null ? null : "Esa marca no existe o está archivada.";
}

/** Each active guide adds to every request of its work: there is a limit, counting every brand's. */
async function tooMany(
  db: Executor,
  work: GuideWork,
  except: string | null,
): Promise<string | null> {
  const active = await db
    .select({ id: guides.id })
    .from(guides)
    .where(
      and(
        eq(guides.work, work),
        eq(guides.active, true),
        except ? ne(guides.id, except) : undefined,
      ),
    );
  return active.length >= MAX_ACTIVE_GUIDES
    ? `Ya hay ${MAX_ACTIVE_GUIDES} guías activas de ${GUIDE_WORK_INFO[work].label.toLowerCase()}: pausá o juntá alguna antes.`
    : null;
}

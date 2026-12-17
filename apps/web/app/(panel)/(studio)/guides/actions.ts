"use server";

import { GUIDE_WORKS, MAX_GUIDE_CHARS, MAX_GUIDE_TITLE_CHARS } from "@radev/core";
import { createGuide, deleteGuide, getGuide, saveGuide, setGuideActive } from "@radev/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireOperator } from "@/lib/session";

// The operator's guides (ADR 0041): create, save (a new version only if the text changed), pause,
// delete and bring back an old version.

export type GuideFormState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | { status: "error"; message: string };

const id = z.uuid();
const fields = z.object({
  // Above the limits: the database query says what is wrong in words, after normalizing.
  title: z.string().max(MAX_GUIDE_TITLE_CHARS * 2, { error: "El título es demasiado largo." }),
  work: z.enum(GUIDE_WORKS, { error: "Elegí para qué trabajo es." }),
  brandId: z.union([z.uuid(), z.literal("")]).transform((v) => (v === "" ? null : v)),
  content: z.string().max(MAX_GUIDE_CHARS * 2, { error: "La guía es demasiado larga." }),
});

const fail = (message: string): GuideFormState => ({ status: "error", message });

export async function createGuideAction(
  _: GuideFormState,
  form: FormData,
): Promise<GuideFormState> {
  await requireOperator();
  const parsed = fields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos.");
  const result = await createGuide(db, parsed.data);
  if (!result.ok) return fail(result.error);
  revalidatePath("/guides");
  redirect(`/guides/${result.guide.id}`);
}

export async function saveGuideAction(_: GuideFormState, form: FormData): Promise<GuideFormState> {
  await requireOperator();
  const parsed = fields.extend({ id }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos.");
  const result = await saveGuide(db, parsed.data);
  if (!result.ok) return fail(result.error);
  revalidatePath("/guides");
  revalidatePath(`/guides/${parsed.data.id}`);
  return {
    status: "ok",
    message: result.newVersion
      ? `Guardada como versión ${result.newVersion}. Los próximos pedidos ya la leen.`
      : "Guardada. El texto no cambió: sigue la misma versión.",
  };
}

export async function setGuideActiveAction(form: FormData): Promise<void> {
  await requireOperator();
  const input = z.object({ id, active: z.enum(["true", "false"]) }).parse(Object.fromEntries(form));
  const result = await setGuideActive(db, { id: input.id, active: input.active === "true" });
  if (!result.ok) throw new Error(result.error);
  revalidatePath("/guides");
  revalidatePath(`/guides/${input.id}`);
}

export async function deleteGuideAction(form: FormData): Promise<void> {
  await requireOperator();
  const input = z.object({ id }).parse(Object.fromEntries(form));
  await deleteGuide(db, input.id);
  revalidatePath("/guides");
  redirect("/guides");
}

/** Brings back an old text as a new version: the history is never rewritten. */
export async function restoreGuideAction(form: FormData): Promise<void> {
  await requireOperator();
  const input = z
    .object({ id, version: z.coerce.number().int().min(1) })
    .parse(Object.fromEntries(form));
  const found = await getGuide(db, input.id);
  const old = found?.versions.find((v) => v.version === input.version);
  if (!found || !old) throw new Error("Esa versión ya no existe.");
  const { guide } = found;
  const result = await saveGuide(db, {
    id: guide.id,
    title: guide.title,
    work: guide.work,
    brandId: guide.brandId,
    content: old.content,
  });
  if (!result.ok) throw new Error(result.error);
  revalidatePath("/guides");
  redirect(`/guides/${guide.id}`);
}

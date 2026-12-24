"use server";

import {
  getBrandById,
  getBrandBySlug,
  listBrandAssets,
  setBrandFootageColor,
  setBrandVideoClosing,
  setBrandVideoType,
  updateBrandTheme,
} from "@radev/db";
import { type BrandTheme, checkTheme, type StylePreset } from "@radev/slides";
import { CAMERA_TEXT_MAX, CAMERA_TYPE_LABELS, cameraTypeSchema } from "@radev/video";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireOperator } from "@/lib/session";

export type IdentityState =
  | { status: "idle" }
  | {
      status: "ok";
      message: string;
      /** What was stored, so the editor treats it as the saved version. */
      saved: { preset: StylePreset; tokens: BrandTheme["tokens"] };
      savedAt: number;
    }
  | { status: "error"; message: string; fields?: Record<string, string> };

const input = z.object({
  id: z.uuid(),
  preset: z.string().min(1),
  tokens: z.string().max(100_000),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Validates the tokens with the preset's schema and stores them complete (defaults filled in). */
export async function saveIdentityAction(_: IdentityState, form: FormData): Promise<IdentityState> {
  await requireOperator();
  const parsed = input.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { status: "error", message: "Datos inválidos." };

  const brand = await getBrandById(db, parsed.data.id);
  if (!brand) return { status: "error", message: "Esa marca ya no existe." };

  const check = checkTheme(parsed.data.preset, parseJson(parsed.data.tokens));
  if (!check.ok) {
    return { status: "error", message: "Hay campos para corregir.", fields: check.fields };
  }

  // Asset tokens may only point to this brand's files.
  const own = new Set((await listBrandAssets(db, brand.id)).map((asset) => asset.id));
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(check.theme.tokens)) {
    if (key.endsWith("Asset") && typeof value === "string" && !own.has(value)) {
      fields[key] = "Ese archivo no es de esta marca o ya no existe.";
    }
  }
  if (Object.keys(fields).length > 0) {
    return { status: "error", message: "Hay campos para corregir.", fields };
  }

  await updateBrandTheme(db, brand.id, {
    stylePreset: check.theme.preset,
    themeTokens: check.theme.tokens as Record<string, unknown>,
  });
  revalidatePath("/", "layout");
  return {
    status: "ok",
    message: "Identidad guardada.",
    saved: { preset: check.theme.preset, tokens: check.theme.tokens },
    savedAt: Date.now(),
  };
}

/** Takes the brand's footage color away (ADR 0043, K3): its new edits start as filmed. */
export async function clearFootageColorAction(form: FormData): Promise<void> {
  await requireOperator();
  const slug = z.string().trim().min(1).max(64).parse(form.get("slug"));
  const brand = await getBrandBySlug(db, slug);
  if (!brand || brand.archivedAt) throw new Error("Esa marca no existe o está archivada.");
  await setBrandFootageColor(db, brand.id, null);
  revalidatePath(`/brands/${brand.slug}/identity`);
}

export type VideoClosingState = { status: "idle" | "ok" | "error"; message: string };

const closingInput = z.object({
  slug: z.string().trim().min(1).max(64),
  closing: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(CAMERA_TEXT_MAX)),
});

/** The phrase the brand's new on-camera videos end with (ADR 0046); empty: the AI's. */
export async function saveVideoClosingAction(
  _previous: VideoClosingState,
  form: FormData,
): Promise<VideoClosingState> {
  await requireOperator();
  const parsed = closingInput.safeParse({ slug: form.get("slug"), closing: form.get("closing") });
  if (!parsed.success) {
    return { status: "error", message: `La frase puede tener hasta ${CAMERA_TEXT_MAX} letras.` };
  }
  const brand = await getBrandBySlug(db, parsed.data.slug);
  if (!brand || brand.archivedAt) {
    return { status: "error", message: "Esa marca no existe o está archivada." };
  }
  await setBrandVideoClosing(db, brand.id, parsed.data.closing || null);
  revalidatePath(`/brands/${brand.slug}/identity`);
  return {
    status: "ok",
    message: parsed.data.closing
      ? "Guardado: los videos nuevos terminan con esta frase."
      : "Guardado: la frase la propone la IA en cada video.",
  };
}

export type VideoTypeState = VideoClosingState;

/** The types the brand's new on-camera videos start with (ADR 0047). */
export async function saveVideoTypeAction(
  _previous: VideoTypeState,
  form: FormData,
): Promise<VideoTypeState> {
  await requireOperator();
  const parsed = z
    .object({ slug: z.string().min(1), type: z.union([z.literal(""), cameraTypeSchema]) })
    .safeParse({ slug: form.get("slug"), type: form.get("type") });
  if (!parsed.success) return { status: "error", message: "Elegí una de la lista." };
  const brand = await getBrandBySlug(db, parsed.data.slug);
  if (!brand || brand.archivedAt) {
    return { status: "error", message: "Esa marca no existe o está archivada." };
  }
  const type = parsed.data.type || null;
  await setBrandVideoType(db, brand.id, type);
  revalidatePath(`/brands/${brand.slug}/identity`);
  return {
    status: "ok",
    message: type
      ? `Guardado: los videos nuevos arrancan con «${CAMERA_TYPE_LABELS[type].name}».`
      : "Guardado: la IA elige las tipografías de cada video nuevo.",
  };
}

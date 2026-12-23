"use client";

import type { GuideWork } from "@radev/core";
import Link from "next/link";
import { createContext, type ReactNode, useContext } from "react";

const GuideBrand = createContext<string | null>(null);

/** The brand of the video on the page: the one a guide saved from it starts with. */
export function GuideBrandProvider({
  brandId,
  children,
}: {
  brandId: string | null;
  children: ReactNode;
}) {
  return <GuideBrand value={brandId}>{children}</GuideBrand>;
}

/**
 * «Guardar como guía»: what was asked of one video, as the start of a guide for all of them
 * (ADR 0041). Opens a new guide with the work, the brand and the request; nothing is saved until
 * then.
 */
export function SaveAsGuide({ work, text }: { work: GuideWork; text: string }) {
  const brand = useContext(GuideBrand);
  const query = new URLSearchParams({ work, text: `- ${text.trim()}\n` });
  if (brand) query.set("brand", brand);
  return (
    <Link
      href={`/guides/new?${query}`}
      className="ml-2 whitespace-nowrap text-xs text-ink-faint underline underline-offset-2 hover:text-ink"
      title="Para que la IA lo tenga en cuenta en todos los videos, no solo en este"
    >
      Guardar como guía
    </Link>
  );
}

/** What was asked of the AI, with the way to turn it into a guide. */
export function AskedOfAi({ work, text }: { work: GuideWork; text: string }) {
  return (
    <p className="text-sm text-ink-dim">
      Le pediste: «{text}»
      <SaveAsGuide work={work} text={text} />
    </p>
  );
}

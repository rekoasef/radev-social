import type { GuideWork } from "@radev/core";
import Link from "next/link";

/**
 * «Guardar como guía»: what was asked of one video, as the start of a guide for all of them
 * (ADR 0041). Opens a new guide with the work and the request; nothing is saved until then.
 */
export function SaveAsGuide({ work, text }: { work: GuideWork; text: string }) {
  const query = new URLSearchParams({ work, text: `- ${text.trim()}\n` });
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

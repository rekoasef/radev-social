"use client";

import { type CameraLook, describeLook, sameLook } from "@radev/video";
import { useState, useTransition } from "react";
import { saveBrandLookAction } from "@/app/(panel)/(studio)/edits/actions";

export type BrandLook = { name: string; look: CameraLook | null };

/** The brand's look (ADR 0054): this video's, saved for the next ones, or none so that each differs. */
export function BrandLookRow({
  editId,
  brand,
  current,
}: {
  editId: string;
  brand: BrandLook;
  current: CameraLook;
}) {
  // What was saved here, until the page brings the brand again.
  const [saved, setSaved] = useState(brand.look);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (look: CameraLook | null, done: string) =>
    start(async () => {
      const result = await saveBrandLookAction({ editId, look });
      if (result.ok) setSaved(look);
      setMessage(result.ok ? done : result.message);
    });
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-ink-dim">
        {saved ? (
          <>
            Los videos nuevos de {brand.name} salen con:{" "}
            <span className="text-ink">{describeLook(saved)}</span>
          </>
        ) : (
          `La IA elige un estilo distinto para cada video de ${brand.name}. Si te gusta cómo quedó este, dejalo fijo.`
        )}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {!(saved && sameLook(saved, current)) && (
          <button
            type="button"
            className="studio-secondary h-7 text-xs"
            disabled={pending}
            onClick={() =>
              save(current, `Guardado: los próximos videos de ${brand.name} salen con este estilo.`)
            }
          >
            {pending ? "Guardando…" : `Usar este estilo siempre en ${brand.name}`}
          </button>
        )}
        {saved && (
          <button
            type="button"
            className="studio-secondary h-7 text-xs"
            disabled={pending}
            onClick={() => save(null, "Listo: la IA vuelve a elegir en cada video.")}
          >
            Que elija la IA
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="text-xs text-ink-dim">
          {message}
        </p>
      )}
    </div>
  );
}

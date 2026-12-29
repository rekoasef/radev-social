"use client";
import type { CameraGraphic } from "@radev/video";
import { X } from "lucide-react";
import { Slider } from "./edit-panels";

type Word = { id: number; text: string };

/** The graphics the AI drew (ADR 0053, D5): what each one explains, its texts, where and how big. */
export function CameraGraphics({
  graphics,
  seen,
  words,
  onGo,
  onChange,
  onText,
  onRemove,
}: {
  graphics: readonly CameraGraphic[];
  /** The words of the ones that found room in the frame. */
  seen: ReadonlySet<number>;
  words: readonly Word[];
  onGo: (at: number) => void;
  onChange: (at: number, change: Partial<Pick<CameraGraphic, "x" | "y" | "width">>) => void;
  onText: (at: number, index: number, text: string) => void;
  onRemove: (at: number) => void;
}) {
  if (graphics.length === 0) {
    return (
      <p className="text-sm text-ink-dim">
        Ninguno. La IA dibuja uno cuando ver algo explica mejor que oírlo. También se lo podés
        pedir: «hacé un gráfico que muestre…», con la frase donde va.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-5">
      {graphics.map((graphic) => {
        const name = `en «${words.find((w) => w.id === graphic.at)?.text ?? "…"}»`;
        return (
          <li key={graphic.at} className="flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <button
                type="button"
                className="w-24 shrink-0 truncate text-left text-xs text-ink-dim hover:text-ink"
                onClick={() => onGo(graphic.at)}
                title="Ver dónde aparece"
              >
                {name}
              </button>
              <p className="min-w-0 flex-1 text-sm text-ink">{graphic.why || graphic.shows}</p>
              <button
                type="button"
                className="studio-secondary h-8"
                onClick={() => onRemove(graphic.at)}
                aria-label={`Sacar el gráfico ${name}`}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            {!seen.has(graphic.at) && (
              <p className="text-xs text-tally-amber">
                No se ve: no entra sin tapar la cara o los subtítulos. Achicalo o sacá el
                acercamiento de ese momento.
              </p>
            )}
            {graphic.design?.elements.map((element, i) =>
              element.kind === "text" ? (
                <input
                  // biome-ignore lint/suspicious/noArrayIndexKey: the index is what says which one it is
                  key={i}
                  aria-label={`Texto ${i + 1} del gráfico ${name}`}
                  value={element.text}
                  maxLength={60}
                  lang="es"
                  onChange={(e) => onText(graphic.at, i, e.currentTarget.value)}
                  className="studio-field h-8 text-sm"
                />
              ) : null,
            )}
            <Slider
              label="Tamaño"
              value={Math.round(graphic.width * 100)}
              onChange={(w) =>
                onChange(graphic.at, { width: Math.min(0.92, Math.max(0.3, w / 100)) })
              }
            />
            <Slider
              label="De izquierda a derecha"
              value={Math.round(graphic.x * 100)}
              onChange={(x) => onChange(graphic.at, { x: x / 100 })}
            />
            <Slider
              label="De arriba a abajo"
              value={Math.round(graphic.y * 100)}
              onChange={(y) => onChange(graphic.at, { y: y / 100 })}
            />
          </li>
        );
      })}
    </ul>
  );
}

"use client";
import {
  CAMERA_LABEL_MAX,
  CAMERA_LABEL_SIZES,
  type CameraLabel,
  cameraLabelSizeSchema,
} from "@radev/video";
import { X } from "lucide-react";
import { Slider } from "./edit-panels";

type Word = { id: number; text: string; frame: number | null };

/** How many words ahead a text can be told to stay for. */
const AHEAD = 40;

/** The free texts (ADR 0053, D3): what each one says, where, from which word and until which one. */
export function CameraLabels({
  labels,
  words,
  onGo,
  onChange,
  onRemove,
}: {
  labels: readonly CameraLabel[];
  /** The words of the video, in order. */
  words: readonly Word[];
  onGo: (at: number) => void;
  onChange: (at: number, change: Partial<Omit<CameraLabel, "at">>) => void;
  onRemove: (at: number) => void;
}) {
  if (labels.length === 0) {
    return (
      <p className="text-sm text-ink-dim">
        Ninguno. Elegí una palabra en el texto y tocá «Texto acá», o pedíselo a la IA diciendo qué
        tiene que decir y dónde.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-5">
      {labels.map((label) => {
        const index = words.findIndex((w) => w.id === label.at);
        const word = words[index];
        if (!word) return null;
        const name = `en «${word.text}»`;
        return (
          <li key={label.at} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="w-24 shrink-0 truncate text-left text-xs text-ink-dim hover:text-ink"
                onClick={() => onGo(label.at)}
                title="Ver dónde aparece"
              >
                {name}
              </button>
              <input
                aria-label={`Qué dice el texto ${name}`}
                value={label.text}
                maxLength={CAMERA_LABEL_MAX}
                lang="es"
                onChange={(e) => onChange(label.at, { text: e.currentTarget.value })}
                className="studio-field h-8 min-w-0 flex-1 text-sm"
              />
              <button
                type="button"
                className="studio-secondary h-8"
                onClick={() => onRemove(label.at)}
                aria-label={`Sacar el texto ${name}`}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            {label.why && <p className="text-xs text-ink-dim">{label.why}</p>}
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label={`Hasta qué palabra se ve el texto ${name}`}
                value={label.until ?? ""}
                onChange={(e) => {
                  const until = e.currentTarget.value;
                  onChange(label.at, { until: until === "" ? null : Number(until) });
                }}
                className="studio-field h-8 text-sm"
              >
                <option value="">Lo que se tarda en leer</option>
                {words.slice(index, index + AHEAD).map((w) => (
                  <option key={w.id} value={w.id}>
                    Hasta «{w.text}»
                  </option>
                ))}
              </select>
              <select
                aria-label={`Tamaño del texto ${name}`}
                value={label.size}
                onChange={(e) =>
                  onChange(label.at, { size: cameraLabelSizeSchema.parse(e.currentTarget.value) })
                }
                className="studio-field h-8 text-sm"
              >
                {cameraLabelSizeSchema.options.map((size) => (
                  <option key={size} value={size}>
                    {CAMERA_LABEL_SIZES[size].name}
                  </option>
                ))}
              </select>
            </div>
            <Slider
              label="De izquierda a derecha"
              value={Math.round(label.x * 100)}
              onChange={(x) => onChange(label.at, { x: x / 100 })}
            />
            <Slider
              label="De arriba a abajo"
              value={Math.round(label.y * 100)}
              onChange={(y) => onChange(label.at, { y: y / 100 })}
            />
          </li>
        );
      })}
    </ul>
  );
}

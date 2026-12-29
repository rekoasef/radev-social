"use client";
import {
  CAMERA_EFFECT_LABELS,
  type CameraEffect,
  type CameraEffectKind,
  cameraEffectKindSchema,
  isTransition,
} from "@radev/video";
import { X } from "lucide-react";

const KINDS = cameraEffectKindSchema.options;

/**
 * The transitions and the hits of the video, one by one (ADR 0053, D3), with the reason of each.
 * `unseen`: why one is not drawn (a cut by hand took away the change it was on).
 */
export function CameraEffects({
  effects,
  placeOf,
  unseen,
  onGo,
  onChange,
  onRemove,
}: {
  effects: readonly CameraEffect[];
  /** The word as it is said and its second in the video; null: it is not in it. */
  placeOf: (id: number) => { word: string; second: number } | null;
  unseen: (index: number) => string | null;
  onGo: (at: number) => void;
  onChange: (at: number, kind: CameraEffectKind) => void;
  onRemove: (at: number) => void;
}) {
  if (effects.length === 0) {
    return (
      <p className="text-sm text-ink-dim">
        Todos los cortes son secos. Para sumar un efecto, elegí una palabra en el texto y tocá
        «Efecto acá», o pedíselo a la IA.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {effects.map((effect, index) => {
        const place = placeOf(effect.at);
        if (!place) return null;
        const problem = unseen(index);
        return (
          <li key={effect.at} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-sm">
              <button
                type="button"
                className="timecode text-xs text-ink-dim underline-offset-2 hover:underline"
                onClick={() => onGo(effect.at)}
                aria-label={`Ir al efecto en «${place.word}»`}
              >
                {place.second.toFixed(1).replace(".", ",")} s
              </button>
              <span className="min-w-0 truncate text-ink">«{place.word}»</span>
              <select
                aria-label={`Efecto en «${place.word}»`}
                value={effect.kind}
                onChange={(e) =>
                  onChange(effect.at, cameraEffectKindSchema.parse(e.currentTarget.value))
                }
                className="studio-field ml-auto h-8 text-sm"
              >
                <optgroup label="Transiciones">
                  {KINDS.filter(isTransition).map((kind) => (
                    <option key={kind} value={kind}>
                      {CAMERA_EFFECT_LABELS[kind].name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Golpes">
                  {KINDS.filter((kind) => !isTransition(kind)).map((kind) => (
                    <option key={kind} value={kind}>
                      {CAMERA_EFFECT_LABELS[kind].name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <button
                type="button"
                className="text-ink-dim hover:text-ink"
                onClick={() => onRemove(effect.at)}
                aria-label={`Sacar el efecto en «${place.word}»`}
              >
                <X size={15} aria-hidden />
              </button>
            </div>
            <p className="text-xs text-ink-dim">
              {effect.why || CAMERA_EFFECT_LABELS[effect.kind].hint}
            </p>
            {problem && <p className="text-xs text-tally-amber">No se ve: {problem}</p>}
          </li>
        );
      })}
    </ul>
  );
}

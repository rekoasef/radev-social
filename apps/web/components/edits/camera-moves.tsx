"use client";
import {
  CAMERA_ARRIVE_LABELS,
  CAMERA_FEEL_LABELS,
  type CameraMove,
  cameraArriveSchema,
  cameraFeelSchema,
} from "@radev/video";
import { X } from "lucide-react";
import { Slider } from "./edit-panels";

/**
 * The camera's decisions, in the order of the video (ADR 0053, D3): where, how close, how it gets
 * there and why. The operator corrects them here; without any, the camera stays still.
 */
export function CameraMoves({
  moves,
  placeOf,
  onGo,
  onChange,
  onRemove,
}: {
  moves: readonly CameraMove[];
  /** The word as it is said and its second in the video; null: it is not in it. */
  placeOf: (id: number) => { word: string; second: number } | null;
  onGo: (at: number) => void;
  onChange: (at: number, change: Partial<Omit<CameraMove, "at">>) => void;
  onRemove: (at: number) => void;
}) {
  if (moves.length === 0) {
    return (
      <p className="text-sm text-ink-dim">
        Quieta en todo el video. Para moverla, elegí una palabra en el texto y tocá «Mover la cámara
        acá», o pedíselo a la IA.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {moves.map((move) => {
        const place = placeOf(move.at);
        if (!place) return null;
        const name = `en «${place.word}»`;
        return (
          <li key={move.at} className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm">
              <button
                type="button"
                className="timecode text-xs text-ink-dim underline-offset-2 hover:underline"
                onClick={() => onGo(move.at)}
                aria-label={`Ir a la cámara ${name}`}
              >
                {place.second.toFixed(1).replace(".", ",")} s
              </button>
              <span className="min-w-0 truncate text-ink">«{place.word}»</span>
              {move.point && <span className="text-xs text-ink-dim">mira lo que se señala</span>}
              <button
                type="button"
                className="ml-auto text-ink-dim hover:text-ink"
                onClick={() => onRemove(move.at)}
                aria-label={`Sacar la cámara ${name}`}
              >
                <X size={15} aria-hidden />
              </button>
            </div>
            {move.why && <p className="text-xs text-ink-dim">{move.why}</p>}
            <Slider
              label="Qué tan cerca"
              value={Math.round(move.zoom * 100)}
              min={100}
              max={200}
              onChange={(value) => onChange(move.at, { zoom: value / 100 })}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label={`Cómo llega ${name}`}
                value={move.arrive}
                onChange={(e) =>
                  onChange(move.at, {
                    arrive: cameraArriveSchema.parse(e.currentTarget.value),
                    until: null,
                  })
                }
                className="studio-field h-9 text-sm"
              >
                {Object.entries(CAMERA_ARRIVE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                aria-label={`Pulso ${name}`}
                value={move.feel}
                onChange={(e) =>
                  onChange(move.at, { feel: cameraFeelSchema.parse(e.currentTarget.value) })
                }
                className="studio-field h-9 text-sm"
              >
                {Object.entries(CAMERA_FEEL_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

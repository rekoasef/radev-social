"use client";

import { STYLE_LABELS, STYLE_USES, VIDEO_STYLES, type VideoStyle } from "@radev/core";
import { useActionState, useId, useState } from "react";
import { changeStyleAction, type DeskState } from "@/app/(panel)/(studio)/videos/desk-actions";
import { DeskErrors } from "./desk-errors";

const idle: DeskState = { status: "idle" };

const COST = {
  script: "Vuelve a dibujar los cuadros. No gasta nada.",
  video: "Vuelve a renderizar con la misma voz. No gasta voz.",
} as const;

/** The editing style at either desk: what it has and how to change it (ADR 0040). */
export function ChangeStyle({
  videoId,
  style,
  desk,
  paused,
}: {
  videoId: string;
  style: VideoStyle;
  desk: keyof typeof COST;
  paused: boolean;
}) {
  const [state, action, pending] = useActionState(changeStyleAction, idle);
  const [picked, setPicked] = useState<VideoStyle>(style);
  const id = useId();
  return (
    <section className="desk-panel flex flex-col gap-2">
      <form action={action} className="flex flex-col gap-2">
        <input type="hidden" name="videoId" value={videoId} />
        <label htmlFor={id} className="plate-text text-ink">
          Estilo
        </label>
        <select
          id={id}
          name="style"
          value={picked}
          onChange={(event) => setPicked(event.target.value as VideoStyle)}
          className="console-field w-full text-sm"
        >
          {VIDEO_STYLES.map((s) => (
            <option key={s} value={s}>
              {STYLE_LABELS[s]}
              {s === style ? " (el de este video)" : ""}
            </option>
          ))}
        </select>
        <p className="text-sm text-ink-faint">
          {STYLE_USES[picked]} {picked !== style && COST[desk]}
        </p>
        {state.status === "error" && <DeskErrors messages={state.messages} />}
        {picked !== style && (
          <button type="submit" className="console-button" disabled={pending || paused}>
            {pending ? "Cambiando…" : `Cambiar a ${STYLE_LABELS[picked]}`}
          </button>
        )}
      </form>
    </section>
  );
}

"use client";

import { CAMERA_TYPE_LABELS, type CameraType, cameraTypeSchema } from "@radev/video";
import { useActionState, useId, useState } from "react";
import {
  saveVideoTypeAction,
  type VideoTypeState,
} from "@/app/(panel)/brands/[slug]/identity/actions";

const idle: VideoTypeState = { status: "idle", message: "" };

/** The types every new on-camera video of the brand starts with (ADR 0047). */
export function VideoTypeForm({
  slug,
  type,
  readOnly,
}: {
  slug: string;
  /** null: the AI chooses them in each video (ADR 0052). */
  type: CameraType | null;
  readOnly: boolean;
}) {
  const [state, action, pending] = useActionState(saveVideoTypeAction, idle);
  const [chosen, setChosen] = useState(type);
  const id = useId();
  return (
    <form action={action} className="flex max-w-2xl flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <label htmlFor={id} className="text-sm text-ink">
        Tipografías de los videos
      </label>
      <select
        id={id}
        name="type"
        value={chosen ?? ""}
        disabled={readOnly}
        onChange={(e) => {
          const { value } = e.currentTarget;
          setChosen(value === "" ? null : cameraTypeSchema.parse(value));
        }}
        className="studio-field h-9 text-sm"
      >
        <option value="">La IA elige en cada video</option>
        {Object.entries(CAMERA_TYPE_LABELS).map(([value, { name }]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-xs text-ink-dim">
        {chosen
          ? CAMERA_TYPE_LABELS[chosen].hint
          : "Según el tema, sin repetir las de los dos últimos videos."}
      </p>
      {!readOnly && (
        <button type="submit" disabled={pending} className="console-button self-start">
          {pending ? "Guardando…" : "Guardar las tipografías"}
        </button>
      )}
      <p role="status" className="text-sm text-ink-dim">
        {state.message}
      </p>
    </form>
  );
}

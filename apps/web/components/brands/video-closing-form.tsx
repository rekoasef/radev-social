"use client";

import { CAMERA_TEXT_MAX } from "@radev/video";
import { useActionState, useId, useState } from "react";
import {
  saveVideoClosingAction,
  type VideoClosingState,
} from "@/app/(panel)/brands/[slug]/identity/actions";

const idle: VideoClosingState = { status: "idle", message: "" };

/** The phrase every new on-camera video of the brand ends with (ADR 0046, T1). */
export function VideoClosingForm({
  slug,
  closing,
  readOnly,
}: {
  slug: string;
  closing: string | null;
  readOnly: boolean;
}) {
  const [state, action, pending] = useActionState(saveVideoClosingAction, idle);
  const [text, setText] = useState(closing ?? "");
  const id = useId();
  return (
    <form action={action} className="flex max-w-2xl flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <label htmlFor={id} className="text-sm text-ink">
        Frase de la placa final
      </label>
      <input
        id={id}
        name="closing"
        value={text}
        maxLength={CAMERA_TEXT_MAX}
        placeholder="La propone la IA en cada video"
        lang="es"
        disabled={readOnly}
        onChange={(e) => setText(e.currentTarget.value)}
        className="studio-field h-9 text-sm"
      />
      {!readOnly && (
        <button type="submit" disabled={pending} className="console-button self-start">
          {pending ? "Guardando…" : "Guardar la frase"}
        </button>
      )}
      <p role="status" className="text-sm text-ink-dim">
        {state.message}
      </p>
    </form>
  );
}

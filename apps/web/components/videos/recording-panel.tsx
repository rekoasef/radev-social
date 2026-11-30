"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Tally } from "@/components/console/tally";
import { CopyButton } from "@/components/posts/copy-button";
import type { RecordingState } from "@/lib/video-recording";

/** «Tu voz» at the script desk: the text to read, and the audio instead of the AI voice. */
export function RecordingPanel({
  videoId,
  script,
  recording,
  paused,
}: {
  videoId: string;
  /** The narration, one scene per paragraph. */
  script: string;
  recording: RecordingState;
  paused: boolean;
}) {
  const router = useRouter();
  const inputId = useId();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(init: RequestInit) {
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/videos/${videoId}/recording`, init);
      if (!response.ok) {
        const body: { message?: string } = await response.json().catch(() => ({}));
        setError(body.message ?? "No se pudo. Probá de nuevo.");
      }
      router.refresh();
    } catch {
      setError("No se pudo conectar. Probá de nuevo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="Tu voz" className="desk-panel flex flex-col gap-3">
      <h2 className="plate-text text-ink">Tu voz</h2>
      <p className="text-sm text-ink-faint">
        Si subís tu grabación, el video usa tu voz y no gasta créditos. Leé el guion tal cual, en un
        solo audio. Cambiá el texto antes de grabar.
      </p>
      <details className="text-sm text-ink-dim">
        <summary className="cursor-pointer text-ink">Texto para leer</summary>
        <p className="mt-2 leading-relaxed whitespace-pre-line">{script}</p>
      </details>
      <CopyButton label="Copiar el texto" text={script} />

      {recording.state === "listening" && (
        <Tally state="cued">Escuchando tu audio… puede tardar unos minutos.</Tally>
      )}
      {recording.state === "ready" && (
        <p className="text-sm text-ink">
          Audio listo: reconocí el {Math.round(recording.match * 100)} % del guion.
        </p>
      )}
      {recording.state === "problem" && (
        <p role="alert" className="text-sm text-tally-amber">
          {recording.message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-tally-amber">
          {error}
        </p>
      )}

      <label htmlFor={inputId} className="text-sm text-ink-dim">
        {recording.state === "none" ? "Subir audio" : "Subir otro audio"}
      </label>
      <input
        id={inputId}
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.webm,.aac"
        disabled={sending || paused}
        className="console-field w-full text-sm"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          const body = new FormData();
          body.set("audio", file);
          void send({ method: "POST", body });
        }}
      />
      {sending && <p className="text-sm text-ink-faint">Subiendo…</p>}
      {recording.state !== "none" && (
        <button
          type="button"
          className="console-button"
          disabled={sending || paused}
          onClick={() => void send({ method: "DELETE" })}
        >
          Usar la voz de la IA
        </button>
      )}
    </section>
  );
}

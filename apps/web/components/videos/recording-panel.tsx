"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Tally } from "@/components/console/tally";
import { CopyButton } from "@/components/posts/copy-button";
import type { RecordingPart } from "@/lib/video-recording";

/** «Tu voz» at the script desk: the text to read, and the audio instead of the AI voice. */
export function RecordingPanel({
  videoId,
  parts,
  paused,
}: {
  videoId: string;
  /** One for a short video; one per chapter for a long one (ADR 0034). */
  parts: RecordingPart[];
  paused: boolean;
}) {
  const many = parts.length > 1;
  return (
    <section aria-label="Tu voz" className="desk-panel flex flex-col gap-3">
      <h2 className="plate-text text-ink">Tu voz</h2>
      <p className="text-sm text-ink-faint">
        {many
          ? "Si subís tus grabaciones, el video usa tu voz y no gasta créditos. Un audio por capítulo, leyendo el texto tal cual: hacen falta todos. Cambiá el texto antes de grabar."
          : "Si subís tu grabación, el video usa tu voz y no gasta créditos. Leé el guion tal cual, en un solo audio. Cambiá el texto antes de grabar."}
      </p>
      {parts.map((part) => (
        <PartRecording
          key={part.part ?? 0}
          videoId={videoId}
          part={part}
          titled={many}
          paused={paused}
        />
      ))}
    </section>
  );
}

function PartRecording({
  videoId,
  part,
  titled,
  paused,
}: {
  videoId: string;
  part: RecordingPart;
  titled: boolean;
  paused: boolean;
}) {
  const router = useRouter();
  const inputId = useId();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { recording, script } = part;
  const url = `/videos/${videoId}/recording${part.part ? `?part=${part.part}` : ""}`;

  async function send(init: RequestInit) {
    setSending(true);
    setError(null);
    try {
      const response = await fetch(url, init);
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
    <div className={`flex flex-col gap-3 ${titled ? "border-t border-bezel pt-3" : ""}`}>
      {titled && <h3 className="text-sm font-semibold text-ink">{part.label}</h3>}
      <details className="text-sm text-ink-dim">
        <summary className="cursor-pointer text-ink">Texto para leer</summary>
        <p className="mt-2 leading-relaxed whitespace-pre-line">{script}</p>
      </details>
      <CopyButton label="Copiar el texto" text={script} />

      {recording.state === "listening" && (
        <Tally state="cued">Escuchando tu audio… tarda unas cinco veces lo que dura.</Tally>
      )}
      {recording.state === "ready" && (
        <p className="text-sm text-ink">
          Audio listo: reconocí el {Math.round(recording.match * 100)} % del texto.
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
          {titled ? "Sacar este audio" : "Usar la voz de la IA"}
        </button>
      )}
    </div>
  );
}

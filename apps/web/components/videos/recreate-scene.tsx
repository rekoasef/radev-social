"use client";

import { useEffect, useId, useState } from "react";
import { recreationStatusAction } from "@/app/(panel)/(studio)/videos/desk-actions";
import { CopyButton } from "@/components/posts/copy-button";

/** After this long without an answer, the video-worker is probably not running. */
const SLOW_MS = 25_000;

type Upload =
  | { step: "idle" }
  | { step: "sending" }
  | { step: "waiting"; jobId: string; since: number }
  | { step: "done"; ok: boolean; message: string };

/**
 * «Recrear con IA» (ADR 0036): the prompt to make the scene's image in ChatGPT, and the upload of
 * what came out. Once the video-worker adds it to the sheet, `onAdded` puts it on the scene.
 */
export function RecreateScene({
  videoId,
  prompt,
  onAdded,
}: {
  videoId: string;
  prompt: string;
  onAdded: (imageId: string) => void;
}) {
  const [upload, setUpload] = useState<Upload>({ step: "idle" });
  const [slow, setSlow] = useState(false);
  const inputId = useId();

  useEffect(() => {
    if (upload.step !== "waiting") return;
    const timer = setInterval(async () => {
      setSlow(Date.now() - upload.since > SLOW_MS);
      const status = await recreationStatusAction(videoId, upload.jobId);
      if (status.state !== "done") return;
      const { result } = status;
      setUpload({ step: "done", ok: result.ok, message: result.message });
      if (result.ok) onAdded(result.imageId);
    }, 2000);
    return () => clearInterval(timer);
  }, [upload, videoId, onAdded]);

  async function send(file: File) {
    setSlow(false);
    setUpload({ step: "sending" });
    const body = new FormData();
    body.set("image", file);
    try {
      const response = await fetch(`/videos/${videoId}/recreation`, { method: "POST", body });
      const answer: { jobId?: string; message?: string } = await response.json().catch(() => ({}));
      setUpload(
        response.ok && answer.jobId
          ? { step: "waiting", jobId: answer.jobId, since: Date.now() }
          : { step: "done", ok: false, message: answer.message ?? "No se pudo. Probá de nuevo." },
      );
    } catch {
      setUpload({ step: "done", ok: false, message: "No se pudo conectar. Probá de nuevo." });
    }
  }

  const busy = upload.step === "sending" || upload.step === "waiting";
  return (
    <details className="flex flex-col gap-2 text-sm">
      <summary className="plate-text cursor-pointer text-ink-faint">Recrear con IA</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-ink-dim">
          Si ninguna imagen muestra lo que dice la escena: copiá el prompt, creá la imagen en
          ChatGPT y subila acá. En el video va a decir «Recreación con IA». Nunca la cara de una
          persona real.
        </p>
        <details className="text-ink-dim">
          <summary className="cursor-pointer text-ink">Ver el prompt</summary>
          <p className="mt-2 leading-relaxed whitespace-pre-line">{prompt}</p>
        </details>
        <CopyButton label="Copiar el prompt" text={prompt} />
        <label htmlFor={inputId} className="text-ink-dim">
          Subir la imagen (JPG, PNG o WebP)
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          disabled={busy}
          className="console-field w-full text-sm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void send(file);
          }}
        />
        <p role="status" className="text-ink-dim">
          {upload.step === "sending" && "Subiendo…"}
          {upload.step === "waiting" &&
            (slow
              ? "Sigue esperando: ¿está corriendo el video-worker?"
              : "El video-worker la está sumando.")}
          {upload.step === "done" && (
            <span className={upload.ok ? "text-tally-green" : "text-tally-red"}>
              {upload.ok ? "Lista: la pongo en la escena." : upload.message}
            </span>
          )}
        </p>
      </div>
    </details>
  );
}

"use client";

import {
  EDIT_MAX_TOTAL_BYTES,
  EDIT_RECORDINGS_MAX,
  EDIT_ZONE_EXTENSIONS,
  type EditUploadZone,
  formatBytes,
} from "@radev/core";
import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { type EditActionState, finishUploadingAction } from "@/app/(panel)/(studio)/edits/actions";

// The upload of an edit's material, in parts of 8 MB (ADR 0037). Files go one at a time; a part
// that fails is sent again (up to five times, waiting longer each time), and the server always
// says how many bytes it has, so a lost answer never duplicates anything.

const ZONES = {
  recording: {
    title: "Grabación a cámara",
    hint: `La persona hablando, con sus errores y pausas. Si grabaste en más de un lugar, hasta ${EDIT_RECORDINGS_MAX} videos: subilos de a uno, en el orden en que van.`,
  },
  media: { title: "Tomas y fotos", hint: "Videos MP4, MOV o WebM y fotos JPG, PNG o WebP." },
  logo: { title: "Logo", hint: "PNG con fondo transparente, si tenés." },
  music: { title: "Música", hint: "Opcional. Sin música, se genera una." },
  voice: { title: "Tu voz", hint: "La locución grabada, en MP3, M4A o WAV." },
} as const satisfies Record<EditUploadZone, { title: string; hint: string }>;

/** In an on-camera video, the other videos and photos go over the voice. */
/** What makes the most difference before editing (2026-12-30). */
const RECORDING_TIPS = [
  "Ponete de frente a una ventana o una luz: que te ilumine la cara, no la espalda.",
  "Sin nada justo detrás de la cabeza (ni un ventilador ni un cuadro), y con aire arriba.",
  "Nombrá las cosas en vez de decir «acá» o «esto»: lo que nombrás es lo que se puede mostrar.",
  "Terminá diciendo qué querés que hagan: «seguime», «escribime» o «comentá».",
];
const FILLER = { title: "Tomas de apoyo", hint: "Opcional. Videos y fotos de lo que se cuenta." };

type Item = {
  key: string;
  zone: EditUploadZone;
  file: File;
  sent: number;
  state: "waiting" | "sending" | "done" | "error";
  message?: string;
};

class Refused extends Error {}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

async function sendFile(
  editId: string,
  item: Item,
  onProgress: (sent: number) => void,
): Promise<void> {
  const start = await fetch(`/edits/${editId}/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ zone: item.zone, name: item.file.name, size: item.file.size }),
  });
  const started = await readJson(start);
  if (!start.ok) throw new Refused(String(started.message ?? "No se pudo empezar la subida."));
  const uploadId = String(started.uploadId);
  const chunk = Number(started.chunkBytes);
  const base = `/edits/${editId}/upload/${uploadId}`;

  let offset = 0;
  let failures = 0;
  while (offset < item.file.size) {
    try {
      const response = await fetch(`${base}?offset=${offset}`, {
        method: "PUT",
        body: item.file.slice(offset, Math.min(offset + chunk, item.file.size)),
      });
      const body = await readJson(response);
      // 409: a gap; the answer says where to go on from.
      if ((response.ok || response.status === 409) && typeof body.received === "number") {
        offset = body.received;
        failures = 0;
        onProgress(offset);
        continue;
      }
      if (response.status < 500) throw new Refused(String(body.message ?? "Parte rechazada."));
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Refused) throw error;
      failures++;
      if (failures > 5) throw new Error("Se cortó la conexión. Probá de nuevo.");
      await wait(1000 * 2 ** failures);
    }
  }

  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(base, { method: "POST" });
      // A 404 after a lost answer: the end already arrived.
      if (response.ok || (response.status === 404 && attempt > 1)) return;
      const body = await readJson(response);
      if (response.status < 500) throw new Refused(String(body.message ?? "No se pudo terminar."));
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Refused || attempt >= 5) throw error;
      await wait(1000 * 2 ** attempt);
    }
  }
}

export function EditUploader({
  editId,
  zones,
  usedBytes,
  canFinish,
}: {
  editId: string;
  zones: EditUploadZone[];
  usedBytes: number;
  canFinish: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const running = useRef(false);
  const [finishState, finishAction, finishing] = useActionState(finishUploadingAction, {
    status: "idle",
  } as EditActionState);
  const onCamera = zones.includes("recording");
  const busy = items.some((item) => item.state === "waiting" || item.state === "sending");

  const update = useCallback((key: string, change: Partial<Item>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }, []);

  // One file at a time, in the order they were picked.
  useEffect(() => {
    if (running.current) return;
    const next = items.find((item) => item.state === "waiting");
    if (!next) return;
    running.current = true;
    update(next.key, { state: "sending" });
    sendFile(editId, next, (sent) => update(next.key, { sent }))
      .then(() => {
        update(next.key, { state: "done", sent: next.file.size });
        router.refresh();
      })
      .catch((error: Error) => update(next.key, { state: "error", message: error.message }))
      .finally(() => {
        running.current = false;
        setItems((list) => [...list]);
      });
  }, [items, editId, router, update]);

  // Leaving the page in the middle loses the file being sent.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  function add(zone: EditUploadZone, files: FileList | null) {
    if (!files) return;
    const added = [...files].map((file) => ({
      key: `${zone}-${file.name}-${file.size}-${crypto.randomUUID()}`,
      zone,
      file,
      sent: 0,
      state: "waiting" as const,
    }));
    setItems((list) => [...list, ...added]);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2">
        {zones.map((zone) => (
          <DropZone
            key={zone}
            zone={zone}
            text={onCamera && zone === "media" ? FILLER : ZONES[zone]}
            onFiles={(files) => add(zone, files)}
          />
        ))}
      </div>

      <p className="timecode text-xs text-ink-dim">
        Usado: {formatBytes(usedBytes)} de {formatBytes(EDIT_MAX_TOTAL_BYTES)}
      </p>

      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.key} className="flex flex-col gap-1.5 rounded-md border border-bezel p-3">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-ink">{item.file.name}</span>
                <span className="timecode shrink-0 text-xs text-ink-dim">
                  {item.state === "done"
                    ? "subido"
                    : item.state === "error"
                      ? "no se subió"
                      : item.state === "waiting"
                        ? "en espera"
                        : `${Math.floor((item.sent / item.file.size) * 100)} %`}
                </span>
              </div>
              <div className="h-1 overflow-hidden rounded bg-bezel">
                <div
                  className={`h-full ${item.state === "error" ? "bg-tally-red" : "bg-tally-green"}`}
                  style={{ width: `${(item.sent / item.file.size) * 100}%` }}
                />
              </div>
              {item.message && (
                <p role="alert" className="text-sm text-tally-red">
                  {item.message}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <form action={finishAction} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="editId" value={editId} />
        <button
          type="submit"
          className="console-button console-button-primary"
          disabled={!canFinish || busy || finishing}
        >
          {finishing ? "Mandando…" : "Listo, prepará el material"}
        </button>
        <span className="text-sm text-ink-faint">
          {busy
            ? "Esperá a que terminen de subir."
            : canFinish
              ? "Después ya no se suma material sin volver a esta pantalla."
              : onCamera
                ? "Subí la grabación a cámara."
                : "Subí al menos un video o una foto."}
        </span>
        {finishState.status === "error" && (
          <p role="alert" className="w-full text-sm text-tally-red">
            {finishState.message}
          </p>
        )}
      </form>
    </div>
  );
}

function DropZone({
  zone,
  text,
  onFiles,
}: {
  zone: EditUploadZone;
  text: { title: string; hint: string };
  onFiles: (files: FileList | null) => void;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const accept = EDIT_ZONE_EXTENSIONS[zone].map((extension) => `.${extension}`).join(",");
  return (
    <fieldset
      className={`flex flex-col gap-2 rounded-md border border-dashed p-4 ${over ? "border-ink bg-panel-raised" : "border-bezel-strong"}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onFiles(event.dataTransfer.files);
      }}
    >
      <legend className="plate-text float-left text-ink-dim">{text.title}</legend>
      <p className="text-sm text-ink-faint">{text.hint}</p>
      {text === ZONES.recording && (
        <details className="text-sm text-ink-dim">
          <summary className="w-fit cursor-pointer hover:text-ink">
            Cómo grabar para que quede mejor
          </summary>
          <ul className="flex list-disc flex-col gap-1 pt-2 pl-5">
            {RECORDING_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </details>
      )}
      <button type="button" className="console-button w-fit" onClick={() => input.current?.click()}>
        <Upload className="size-4" aria-hidden="true" />
        Elegir archivos
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={zone === "media"}
        hidden
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </fieldset>
  );
}

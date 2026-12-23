"use client";

import { type EditPublishRequest, MAX_PUBLISH_NOTE_CHARS } from "@radev/core";
import {
  checkPublishText,
  hashtagsFrom,
  PUBLISH_DESCRIPTION_MAX,
  PUBLISH_TITLE_MAX,
  type PublishDoc,
  publishFullText,
} from "@radev/video";
import { useId, useRef, useState, useTransition } from "react";
import {
  dismissPublishFailureAction,
  drawCoverAction,
  savePublishTextAction,
  writePublishTextAction,
} from "@/app/(panel)/(studio)/edits/publish-actions";
import { Plate } from "@/components/console/plate";
// «Para publicar» (ADR 0045): once the video is approved, its title, description and hashtags (the AI
// writes them, the operator changes them) and its cover, from a moment of the video. All in a ZIP.
import { AskedOfAi } from "@/components/guides/save-as-guide";
import { CopyButton } from "@/components/posts/copy-button";

type Fields = { title: string; description: string; hashtags: string };
const fieldsOf = (doc: PublishDoc | null): Fields => ({
  title: doc?.title ?? "",
  description: doc?.description ?? "",
  hashtags: doc?.hashtags.join(" ") ?? "",
});

export function PublishKit({
  editId,
  latest,
  request,
  known,
  video,
  canDraw,
}: {
  editId: string;
  latest: { version: number; doc: PublishDoc } | null;
  request: EditPublishRequest | null;
  /** The figures the text may say (rule 9). */
  known: readonly string[];
  /** The exported video and the version of the cut it came from. */
  video: { src: string; seconds: number; planVersion: number; vertical: boolean };
  /** False once the material was deleted: the cover can no longer be made. */
  canDraw: boolean;
}) {
  const doc = latest?.doc ?? null;
  const [fields, setFields] = useState(() => fieldsOf(doc));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // A new version from the server is shown without remounting, so the «Guardado» message stays.
  const [shown, setShown] = useState(latest?.version ?? 0);
  if ((latest?.version ?? 0) !== shown) {
    setShown(latest?.version ?? 0);
    setFields(fieldsOf(doc));
  }
  const working = request?.status === "working" ? request.what : null;
  const busy = pending || working !== null;
  const text = {
    title: fields.title.trim(),
    description: fields.description.trim(),
    hashtags: hashtagsFrom(fields.hashtags),
  };
  const saved = fieldsOf(doc);
  const dirty = doc !== null && JSON.stringify(fields) !== JSON.stringify(saved);
  const problems = doc ? checkPublishText(text, known) : [];
  const ids = { title: useId(), description: useId(), hashtags: useId() };

  const save = () =>
    start(async () => {
      if (!latest) return;
      const result = await savePublishTextAction({ editId, baseVersion: latest.version, text });
      setMessage(
        result.ok
          ? { ok: true, text: `Guardado como versión ${result.version}.` }
          : { ok: false, text: result.message },
      );
    });

  return (
    <section aria-labelledby="publish-heading" className="flex flex-col gap-4">
      <Plate id="publish-heading" aside="Paquete">
        Para publicar
      </Plate>
      {!doc && !working && (
        <p className="max-w-[70ch] text-sm text-ink-dim">
          La IA escribe el título, la descripción y los hashtags con lo que se dice en el video. Con
          el título después hacés la portada.
        </p>
      )}
      {working && (
        <p role="status" className="text-sm text-ink">
          {working === "text"
            ? "La IA está escribiendo el texto. Tarda un minuto; podés cerrar la página."
            : "Haciendo la portada. Tarda un minuto, o más si hay un video renderizándose."}
        </p>
      )}
      {request?.status === "failed" && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border-l border-tally-red pl-3"
        >
          <p className="whitespace-pre-line text-sm text-ink">{request.message}</p>
          <form action={dismissPublishFailureAction}>
            <input type="hidden" name="editId" value={editId} />
            <button type="submit" className="console-button">
              Cerrar
            </button>
          </form>
        </div>
      )}

      {doc && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-3">
            {doc.planVersion !== video.planVersion && (
              <p className="border-l border-tally-amber pl-3 text-sm text-ink">
                El video cambió después de escribir este texto: revisalo o pedí uno nuevo.
              </p>
            )}
            <label htmlFor={ids.title} className="plate-text text-ink-dim">
              Título
            </label>
            <input
              id={ids.title}
              className="console-field w-full text-base"
              maxLength={PUBLISH_TITLE_MAX}
              lang="es"
              spellCheck
              disabled={busy}
              value={fields.title}
              onChange={(event) => setFields({ ...fields, title: event.target.value })}
            />
            <label htmlFor={ids.description} className="plate-text text-ink-dim">
              Descripción
            </label>
            <textarea
              id={ids.description}
              className="console-field w-full text-base leading-relaxed"
              rows={6}
              maxLength={PUBLISH_DESCRIPTION_MAX}
              lang="es"
              spellCheck
              disabled={busy}
              value={fields.description}
              onChange={(event) => setFields({ ...fields, description: event.target.value })}
            />
            <label htmlFor={ids.hashtags} className="plate-text text-ink-dim">
              Hashtags
            </label>
            <input
              id={ids.hashtags}
              className="console-field w-full text-base"
              disabled={busy}
              value={fields.hashtags}
              onChange={(event) => setFields({ ...fields, hashtags: event.target.value })}
            />
            {problems.length > 0 && (
              <ul className="flex flex-col gap-1 border-l border-tally-amber pl-3 text-sm text-ink">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="console-button"
                disabled={!dirty || busy}
                onClick={save}
              >
                Guardar
              </button>
              {dirty && (
                <button
                  type="button"
                  className="console-button"
                  disabled={busy}
                  onClick={() => setFields(saved)}
                >
                  Descartar cambios
                </button>
              )}
              <CopyButton text={publishFullText(text)} label="Copiar todo" />
            </div>
          </div>
          <Cover
            editId={editId}
            doc={doc}
            video={video}
            canDraw={canDraw}
            disabled={busy || dirty}
            dirty={dirty}
            onError={(error) => setMessage({ ok: false, text: error })}
          />
        </div>
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className="text-sm text-ink">
          {message.text}
        </p>
      )}

      {doc?.request && <AskedOfAi work="package" text={doc.request} />}
      {!working && (
        <AskText
          editId={editId}
          hasText={doc !== null}
          dirty={dirty}
          onError={(error) => setMessage({ ok: false, text: error })}
        />
      )}
      {doc && (
        <a
          href={`/edits/${editId}/kit`}
          className="console-button console-button-primary w-fit"
          download
        >
          {doc.cover ? "Descargar todo (ZIP)" : "Descargar video y texto (ZIP)"}
        </a>
      )}
    </section>
  );
}

/** The moment of the video for the cover, and the cover made. */
function Cover({
  editId,
  doc,
  video,
  canDraw,
  disabled,
  dirty,
  onError,
}: {
  editId: string;
  doc: PublishDoc;
  video: { src: string; seconds: number; planVersion: number; vertical: boolean };
  canDraw: boolean;
  disabled: boolean;
  dirty: boolean;
  onError: (message: string) => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [second, setSecond] = useState(doc.cover?.second ?? Math.min(1, video.seconds / 2));
  const [pending, start] = useTransition();
  const slider = useId();
  const { cover } = doc;
  const shape = video.vertical ? "aspect-[9/16] max-h-80 w-auto" : "aspect-video w-full";
  const seek = (value: number) => {
    setSecond(value);
    if (player.current) player.current.currentTime = value;
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="plate-text text-ink-dim">Portada</p>
      {cover && (
        <>
          {/* biome-ignore lint/performance/noImgElement: a file of the operator's, served as it is */}
          <img
            src={`/media/edits/${editId}/${cover.file}`}
            alt={`Portada: ${cover.title}`}
            className={`${shape} self-start rounded-md border border-bezel bg-black object-contain`}
          />
          {(cover.title !== doc.title || cover.planVersion !== video.planVersion) && (
            <p className="border-l border-tally-amber pl-3 text-sm text-ink">
              {cover.title !== doc.title
                ? "La portada tiene el título anterior: hacela de nuevo."
                : "El video cambió después de hacer la portada: hacela de nuevo."}
            </p>
          )}
        </>
      )}
      {canDraw ? (
        <>
          <video
            ref={player}
            muted
            playsInline
            preload="auto"
            src={video.src}
            className={`${shape} self-start rounded-md border border-bezel bg-black`}
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = second;
            }}
          />
          <label htmlFor={slider} className="text-sm text-ink-dim">
            Elegí el momento ({second.toFixed(1).replace(".", ",")} s). Sale sin subtítulos ni
            carteles, con el título encima.
          </label>
          <input
            id={slider}
            type="range"
            min={0}
            max={Math.max(0, video.seconds - 0.1)}
            step={0.1}
            value={second}
            onChange={(event) => seek(Number(event.target.value))}
          />
          <button
            type="button"
            className="console-button w-fit"
            disabled={disabled || pending}
            onClick={() =>
              start(async () => {
                const result = await drawCoverAction({ editId, second });
                if (!result.ok) onError(result.message);
              })
            }
          >
            {cover ? "Hacer otra portada" : "Hacer la portada"}
          </button>
          {dirty && <p className="text-sm text-ink-faint">Guardá antes los cambios del texto.</p>}
        </>
      ) : (
        <p className="text-sm text-ink-dim">
          El material original ya se borró: la portada no se puede hacer de nuevo.
        </p>
      )}
    </div>
  );
}

/** A new text, or a change of the saved one (with a note). */
function AskText({
  editId,
  hasText,
  dirty,
  onError,
}: {
  editId: string;
  hasText: boolean;
  dirty: boolean;
  onError: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const id = useId();
  const changing = hasText && note.trim() !== "";
  return (
    <div className="flex flex-col gap-3 rounded-md border border-bezel p-3">
      <label htmlFor={id} className="plate-text text-ink-dim">
        {hasText
          ? "Qué cambiarle al texto (vacío: escribe uno nuevo)"
          : "Algo que quieras que diga (opcional)"}
      </label>
      <textarea
        id={id}
        rows={2}
        lang="es"
        maxLength={MAX_PUBLISH_NOTE_CHARS}
        className="console-field w-full text-sm"
        placeholder={hasText ? "Ej.: un título más corto." : "Ej.: que inviten a escribirnos."}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {dirty && (
        <p className="text-sm text-ink-faint">
          Tenés cambios sin guardar: si la IA escribe otro texto, se pierden.
        </p>
      )}
      <button
        type="button"
        className={`console-button w-fit ${hasText ? "" : "console-button-primary"}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await writePublishTextAction({ editId, note });
            if (result.ok) setNote("");
            else onError(result.message);
          })
        }
      >
        {pending
          ? "Pidiendo…"
          : changing
            ? "Pedir el cambio"
            : hasText
              ? "Escribir otro"
              : "Escribir el texto"}
      </button>
    </div>
  );
}

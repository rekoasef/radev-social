"use client";

import { EDIT_ZONE_EXTENSIONS } from "@radev/core";
import {
  type CameraPlanDoc,
  dropAsk,
  EDIT_FPS,
  keptWord,
  type PanelAsk,
  showPicture,
} from "@radev/video";
import { Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AutoRefresh } from "@/components/videos/auto-refresh";
import type { CameraCutSource } from "@/lib/camera-cut";
import { PanelSection } from "./edit-panels";
import { sendFile } from "./send-file";

// Showing the real thing (ADR 0054): the AI says what picture is missing and over which words; the
// operator uploads it here, without leaving the editor or asking for another cut, and it goes to its
// place on the panel by itself.

const ACCEPT = EDIT_ZONE_EXTENSIONS.media.map((extension) => `.${extension}`).join(",");
/** How long a picture is seen, in frames: enough to look at it, not to get tired. */
const LEAST = 2.5 * EDIT_FPS;
const MOST = 6 * EDIT_FPS;

type Shown = {
  key: string;
  ask: PanelAsk;
  name: string;
  state: "sending" | "preparing" | "error";
  /** From 0 to 1. */
  sent: number;
  /** Its short name once it arrived. */
  ref: string | null;
  message?: string;
};

type Word = { id: number; frame: number | null };

/** The words a picture is seen on: the asked ones, neither a blink nor too long. */
export function pictureUntil(words: readonly Word[], ask: Pick<PanelAsk, "at" | "until">): number {
  const start = words.find((w) => w.id === ask.at)?.frame ?? 0;
  const after = words.filter((w) => w.id >= ask.at && w.frame !== null);
  const seen = after.filter(({ id, frame }) => {
    const since = (frame ?? 0) - start;
    return since < MOST && (id <= ask.until || since < LEAST);
  });
  return seen.at(-1)?.id ?? ask.until;
}

/** The pictures on their way: sent, prepared by the worker and put on the panel when they are ready. */
export function usePictures({
  editId,
  source,
  plan,
  words,
  onChange,
  onDone,
}: {
  editId: string;
  source: CameraCutSource;
  plan: CameraPlanDoc;
  words: readonly Word[];
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc) => void;
  onDone: (at: number, fits: boolean) => void;
}) {
  const [shown, setShown] = useState<Shown[]>([]);
  const update = (key: string, change: Partial<Shown>) =>
    setShown((list) => list.map((one) => (one.key === key ? { ...one, ...change } : one)));

  function send(ask: PanelAsk, file: File) {
    const key = crypto.randomUUID();
    const one: Shown = { key, ask, name: file.name, state: "sending", sent: 0, ref: null };
    setShown((list) => [...list.filter((s) => s.ask.at !== ask.at), one]);
    sendFile(editId, { zone: "media", file, shows: ask.what }, (sent) =>
      update(key, { sent: sent / file.size }),
    )
      .then((ref) =>
        update(
          key,
          ref
            ? { state: "preparing", ref }
            : { state: "error", message: "Se cortó la conexión. Subila de nuevo." },
        ),
      )
      .catch((error: Error) => update(key, { state: "error", message: error.message }));
  }

  // The page is read again while something is being prepared: here it is, or why it is not.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when what the server says changes
  useEffect(() => {
    for (const one of shown) {
      if (one.state !== "preparing") continue;
      const problem = source.assets.find((a) => a.ref === one.ref)?.problem;
      if (problem) update(one.key, { state: "error", message: problem });
      const moment = source.catalog.moments.find((m) => m.clip === one.ref);
      if (!moment) continue;
      setShown((list) => list.filter((s) => s.key !== one.key));
      const { at, frame } = one.ask;
      const until = pictureUntil(words, one.ask);
      const place = (p: CameraPlanDoc) =>
        showPicture(p, { at, until, frame }, source.catalog, moment.id);
      // First the change, which clears the message there was.
      onChange(place);
      onDone(at, place(plan) !== plan);
    }
  }, [source, shown]);

  return {
    shown,
    send,
    forget: (key: string) => setShown((list) => list.filter((s) => s.key !== key)),
    busy: shown.some((s) => s.state === "sending"),
    waiting: shown.some((s) => s.state === "preparing"),
  };
}

export type Pictures = ReturnType<typeof usePictures>;

/** What the AI would like to show, each with its button to upload it. */
export function PictureAsks({
  plan,
  pictures,
  placeOf,
  onGo,
  onChange,
}: {
  plan: CameraPlanDoc;
  pictures: Pictures;
  placeOf: (id: number) => { word: string; second: number } | null;
  onGo: (id: number) => void;
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc) => void;
}) {
  const asks = (plan.asks ?? []).filter((ask) => keptWord(plan, ask.at));
  if (asks.length === 0) return null;
  return (
    <PanelSection title="Para mostrarlo de verdad">
      <p className="text-xs text-ink-dim">
        Con una captura o un video corto se entiende mejor. Entra solo donde lo nombrás.
      </p>
      <ul className="flex flex-col gap-3">
        {asks.map((ask) => {
          const said = placeOf(ask.at)?.word.replace(/[.,;:!?¿¡]+/g, "") ?? "";
          const one = pictures.shown.find((s) => s.ask.at === ask.at);
          return (
            <li key={ask.at} className="flex flex-col gap-2 border-t border-bezel pt-3 text-sm">
              <p className="text-ink">{ask.what}</p>
              <div className="flex flex-wrap items-center gap-2">
                {!one || one.state === "error" ? (
                  <>
                    <PictureButton
                      label={`Subir: ${ask.what}`}
                      onFile={(file) => pictures.send(ask, file)}
                    >
                      Subir
                    </PictureButton>
                    <button
                      type="button"
                      className="studio-secondary h-8"
                      onClick={() => onChange((p) => dropAsk(p, ask.at))}
                    >
                      No la tengo
                    </button>
                  </>
                ) : (
                  <Progress one={one} />
                )}
                <button
                  type="button"
                  className="text-xs text-ink-dim underline-offset-2 hover:text-ink hover:underline"
                  onClick={() => onGo(ask.at)}
                >
                  en «{said}»
                </button>
              </div>
              {one?.message && (
                <p role="alert" className="text-tally-red">
                  {one.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </PanelSection>
  );
}

/** Any picture, where the cursor is. */
export function AddPicture({
  pictures,
  plan,
  here,
}: {
  pictures: Pictures;
  plan: CameraPlanDoc;
  here: () => number | null;
}) {
  const asked = new Set((plan.asks ?? []).map((ask) => ask.at));
  const own = pictures.shown.filter((s) => !asked.has(s.ask.at));
  return (
    <PanelSection title="Subir una captura o un video">
      <p className="text-xs text-ink-dim">Entra donde está el cursor.</p>
      <PictureButton
        label="Subir una captura o un video"
        onFile={(file) => {
          const at = here();
          if (at === null) return;
          const what = file.name.replace(/\.[^.]+$/, "") || "Imagen";
          pictures.send({ at, until: at, what: what.slice(0, 140), frame: "photo" }, file);
        }}
      >
        Elegir archivo
      </PictureButton>
      {own.map((one) => (
        <div key={one.key} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 truncate text-ink">{one.name}</span>
          {one.state === "error" ? (
            <>
              <p role="alert" className="text-tally-red">
                {one.message}
              </p>
              <button
                type="button"
                className="studio-secondary h-8"
                aria-label={`Quitar ${one.name}`}
                onClick={() => pictures.forget(one.key)}
              >
                <X size={14} aria-hidden />
              </button>
            </>
          ) : (
            <Progress one={one} />
          )}
        </div>
      ))}
    </PanelSection>
  );
}

const Progress = ({ one }: { one: Shown }) => (
  <span role="status" className="timecode text-xs text-ink-dim">
    {one.state === "sending" ? `Subiendo ${Math.floor(one.sent * 100)} %` : "Preparándola…"}
  </span>
);

/** Reads the page again while the worker prepares something. */
export const PicturesRefresh = ({ pictures }: { pictures: Pictures }) =>
  pictures.waiting ? <AutoRefresh seconds={3} /> : null;

function PictureButton({
  label,
  onFile,
  children,
}: {
  label: string;
  onFile: (file: File) => void;
  children: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="studio-secondary h-8 w-fit"
        aria-label={label}
        onClick={() => input.current?.click()}
      >
        <Upload size={14} aria-hidden />
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
    </>
  );
}

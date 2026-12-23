"use client";

import type { GuideWork } from "@radev/core";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  draftGuideAction,
  type GuideDraftState,
  guideDraftStatusAction,
} from "@/app/(panel)/(studio)/guides/actions";

const EVERY_MS = 2500;

/**
 * «Redactar como regla» (ADR 0041, P2): the AI writes the request as a guide and it comes back to
 * the form. Nothing is saved, and the operator's own text can be brought back.
 */
export function DraftGuide({
  work,
  brandId,
  text,
  onWaiting,
  onDraft,
  onUndo,
}: {
  work: GuideWork;
  brandId: string;
  text: string;
  onWaiting: (waiting: boolean) => void;
  onDraft: (draft: { title: string; content: string }) => void;
  onUndo: (text: string) => void;
}) {
  const [state, setState] = useState<GuideDraftState | null>(null);
  const [sending, start] = useTransition();
  /** What the operator had written before the draft took its place. */
  const [mine, setMine] = useState<string | null>(null);
  const waitingId = state?.status === "waiting" ? state.id : null;

  const receive = useRef((_: GuideDraftState) => {});
  receive.current = (next) => {
    setState(next);
    if (next.status !== "waiting") onWaiting(false);
    if (next.status === "ready") {
      setMine(text);
      onDraft(next);
    }
  };

  useEffect(() => {
    if (!waitingId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      // A lost connection is not an answer: it looks again.
      const next = await guideDraftStatusAction(waitingId).catch(() => null);
      if (stopped) return;
      if (next) receive.current(next);
      if (!next || next.status === "waiting") timer = setTimeout(look, EVERY_MS);
    };
    timer = setTimeout(look, EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waitingId]);

  const ask = () => {
    setMine(null);
    onWaiting(true);
    start(async () => {
      const next = await draftGuideAction({ work, brandId, request: text }).catch(
        (): GuideDraftState => ({
          status: "error",
          message: "No se pudo mandar el pedido. Probá de nuevo.",
        }),
      );
      receive.current(next);
    });
  };

  const waiting = sending || waitingId !== null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="console-button"
          disabled={waiting || text.trim() === ""}
          onClick={ask}
        >
          {waiting ? "Redactando…" : "Redactar como regla"}
        </button>
        {waitingId && (
          <button
            type="button"
            className="text-sm text-ink-dim underline underline-offset-2 hover:text-ink"
            onClick={() => {
              setState(null);
              onWaiting(false);
            }}
          >
            Dejar de esperar
          </button>
        )}
        {mine !== null && !waiting && (
          <button
            type="button"
            className="text-sm text-ink-dim underline underline-offset-2 hover:text-ink"
            onClick={() => {
              onUndo(mine);
              setMine(null);
              setState(null);
            }}
          >
            Volver a mi texto
          </button>
        )}
      </div>
      <p
        role={state?.status === "error" ? "alert" : "status"}
        className={
          state?.status === "error"
            ? "border-l border-tally-red pl-3 text-sm text-ink"
            : "text-sm text-ink-faint"
        }
      >
        {state?.status === "error"
          ? state.message
          : state?.status === "ready"
            ? "Así la leería la IA. Corregí lo que quieras: se guarda recién cuando la creás."
            : waitingId
              ? state?.status === "waiting" && state.started
                ? "La IA la está escribiendo."
                : "En la cola. Si la IA está con un video, espera a que termine."
              : "Escribí con tus palabras qué querés que cambie y la IA lo pasa a reglas claras."}
      </p>
    </div>
  );
}

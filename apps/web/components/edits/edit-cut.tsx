"use client";

import { useActionState, useId, useState } from "react";
import { askAiAction, type EditActionState } from "@/app/(panel)/edits/actions";
import type { EditCutView } from "@/lib/edit-cut";
import { EditPlayer, type EditSeek } from "./edit-player";

// The editor (ADR 0037), first part: the AI's cut playing live, its scenes with the check's doubts
// and «Pedirle a la IA». Editing by hand comes in E4.

const idle: EditActionState = { status: "idle" };

function List({ title, items }: { title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="plate-text text-ink-dim">{title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function EditCut({ editId, cut }: { editId: string; cut: EditCutView }) {
  const [seek, setSeek] = useState<EditSeek | null>(null);
  const doubts = cut.scenes.filter((scene) => scene.doubt).length;
  const seconds = String(Math.round(cut.seconds)).replace(".", ",");

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        <EditPlayer props={cut.player} seek={seek} />
        <p className="text-sm text-ink-dim">
          {cut.scenes.length} escenas · {seconds} s · versión {cut.planVersion}. Todavía sin voz: el
          relato de cada escena está en la lista.
        </p>
        <AskAi editId={editId} />
      </div>

      <div className="flex flex-col gap-5">
        <p className="text-sm text-ink">{cut.plan.idea}</p>
        {cut.plan.request && (
          <p className="text-sm text-ink-dim">Le pediste: «{cut.plan.request}»</p>
        )}
        <p
          role="status"
          className={`text-sm ${!cut.checked ? "text-ink-dim" : doubts ? "text-tally-amber" : "text-tally-green"}`}
        >
          {!cut.checked
            ? "El control no se pudo hacer en esta versión: mirá cada escena con atención."
            : doubts === 0
              ? "El control miró cada escena y no encontró problemas."
              : `El control tiene dudas en ${doubts} ${doubts === 1 ? "escena" : "escenas"}: están marcadas.`}
        </p>

        <ol className="flex flex-col gap-3">
          {cut.scenes.map((scene) => (
            <li
              key={scene.n}
              className={`flex gap-3 rounded-md border bg-panel p-3 ${scene.doubt ? "border-tally-amber" : "border-bezel"}`}
            >
              <button
                type="button"
                onClick={() => setSeek({ frame: scene.startFrame, key: Date.now() })}
                className="shrink-0 self-start overflow-hidden rounded-sm border border-bezel"
                aria-label={`Ver la escena ${scene.n}`}
              >
                {scene.thumbnail ? (
                  // biome-ignore lint/performance/noImgElement: a private file served with the session
                  <img src={scene.thumbnail} alt="" className="h-24 w-24 object-cover" />
                ) : (
                  <span className="flex h-24 w-24 items-center justify-center text-xs text-ink-dim">
                    {scene.asset}
                  </span>
                )}
              </button>
              <div className="flex min-w-0 flex-col gap-1 text-sm">
                <p className="plate-text text-ink-dim">
                  Escena {scene.n} · {scene.asset} · {scene.span}
                  {scene.keepSound ? " · con su sonido" : ""}
                </p>
                {scene.title && <p className="font-semibold text-ink">{scene.title}</p>}
                {scene.say && <p className="text-ink">«{scene.say}»</p>}
                {scene.chips.length > 0 && (
                  <p className="text-ink-dim">En pantalla: {scene.chips.join(" · ")}</p>
                )}
                <p className="text-ink-dim">{scene.why}</p>
                {scene.doubt && (
                  <p className="text-tally-amber">
                    Duda del control: {scene.doubt.problem} (se ve: {scene.doubt.seen})
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>

        {cut.plan.end && (
          <p className="text-sm text-ink">
            Placa final: «{cut.plan.end.title}»{cut.plan.end.cta ? ` · ${cut.plan.end.cta}` : ""}
          </p>
        )}
        <List title="La IA te pregunta" items={cut.plan.questions} />
        <List title="Lo que pediste y no aparece en el material" items={cut.plan.missing} />
        <List title="Lo que dejó afuera" items={cut.plan.discarded} />
      </div>
    </div>
  );
}

/** «Pedirle a la IA»: a note about what to change; the AI redoes the cut from the current one. */
function AskAi({ editId }: { editId: string }) {
  const [state, action, pending] = useActionState(askAiAction, idle);
  const noteId = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="editId" value={editId} />
      <label htmlFor={noteId} className="plate-text text-ink-dim">
        Pedirle cambios a la IA
      </label>
      <textarea
        id={noteId}
        name="note"
        rows={3}
        lang="es"
        required
        minLength={5}
        maxLength={500}
        placeholder="Ej.: más corto, que arranque con la fogata y sacá la escena 4."
        className="console-field w-full text-sm"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="console-button" disabled={pending}>
          {pending ? "Enviando…" : "Pedir el cambio"}
        </button>
        {state.status === "error" && (
          <p role="alert" className="text-sm text-tally-red">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}

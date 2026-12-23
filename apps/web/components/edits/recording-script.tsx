"use client";

import {
  EDIT_RECORDINGS_MAX,
  type EditScriptRequest,
  MAX_SCRIPT_NOTE_CHARS,
  RECORDING_SCRIPT_SECONDS,
  spokenSeconds,
} from "@radev/core";
import {
  checkRecordingScript,
  MAX_SCRIPT_PART_CHARS,
  type RecordingScriptDoc,
  recordingScriptSpoken,
  type ScriptPart,
  scriptLengthProblem,
  scriptPartLabels,
} from "@radev/video";
import { useActionState, useId, useState, useTransition } from "react";
import {
  dismissScriptFailureAction,
  type ScriptActionState,
  saveScriptAction,
  writeScriptAction,
} from "@/app/(panel)/(studio)/edits/script-actions";
import { Plate } from "@/components/console/plate";
// «Guion para grabar» (ADR 0044): on camera, before recording. The AI writes it (the video-worker);
// here it is read, changed by hand, asked to change and brought back from an older version.
import { AskedOfAi } from "@/components/guides/save-as-guide";
import { Teleprompter } from "./teleprompter";

export type ScriptVersion = {
  version: number;
  byHand: boolean;
  when: string;
  doc: RecordingScriptDoc;
};

const idle: ScriptActionState = { status: "idle" };
const same = (a: readonly ScriptPart[], b: readonly ScriptPart[]) =>
  JSON.stringify(a) === JSON.stringify(b);

export function RecordingScript({
  editId,
  versions,
  request,
  context,
}: {
  editId: string;
  /** Oldest first. */
  versions: readonly ScriptVersion[];
  request: EditScriptRequest | null;
  /** The request and the data of the edit: the only place numbers can come from (rule 9). */
  context: { brief: string; facts: string };
}) {
  const latest = versions.at(-1) ?? null;
  const writing = request?.status === "writing";
  const [parts, setParts] = useState<ScriptPart[]>(latest?.doc.parts ?? []);
  const [seconds, setSeconds] = useState(latest?.doc.seconds ?? 45);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  // A new version from the server (saved here or written by the AI) is shown without remounting:
  // the «Guardado» message stays. Nothing is lost: while the AI writes, the text cannot change.
  const [shown, setShown] = useState(latest?.version ?? 0);
  if ((latest?.version ?? 0) !== shown) {
    setShown(latest?.version ?? 0);
    setParts(latest?.doc.parts ?? []);
    setSeconds(latest?.doc.seconds ?? 45);
  }
  const [saving, startSaving] = useTransition();
  const [reading, setReading] = useState(false);
  // Full screen where the browser lets (Android); on the iPhone the dialog covers the page anyway.
  const openPrompter = () => {
    setReading(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const closePrompter = () => {
    setReading(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  const dirty =
    latest !== null && (!same(parts, latest.doc.parts) || seconds !== latest.doc.seconds);

  const save = () =>
    startSaving(async () => {
      if (!latest) return;
      const result = await saveScriptAction({
        editId,
        baseVersion: latest.version,
        script: { seconds, parts, request: null },
      });
      setMessage(
        result.ok
          ? { tone: "ok", text: `Guardado como versión ${result.version}.` }
          : { tone: "error", text: result.message },
      );
    });

  return (
    <section aria-labelledby="script-heading" className="flex flex-col gap-4">
      <Plate id="script-heading" aside="Opcional">
        Guion para grabar
      </Plate>
      {!latest && !writing && (
        <p className="max-w-[70ch] text-sm text-ink-dim">
          Si querés, la IA te escribe lo que vas a decir: el gancho, los puntos y el cierre, del
          largo que elijas, con tu pedido y tus datos. Después lo grabás leyéndolo.
        </p>
      )}
      <RecordingTips />
      {writing && (
        <p className="text-sm text-ink">
          La IA está escribiendo el guion de unos {request.seconds} s. Tarda un minuto; podés cerrar
          la página.
        </p>
      )}
      {request?.status === "failed" && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border-l border-tally-red pl-3"
        >
          <p className="whitespace-pre-line text-sm text-ink">{request.message}</p>
          <form action={dismissScriptFailureAction}>
            <input type="hidden" name="editId" value={editId} />
            <button type="submit" className="console-button">
              Cerrar
            </button>
          </form>
        </div>
      )}

      {latest && (
        <ScriptEditor
          parts={parts}
          seconds={seconds}
          onChange={setParts}
          context={context}
          disabled={writing}
        />
      )}
      {latest && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="console-button console-button-primary"
            onClick={openPrompter}
          >
            Leer mientras grabo
          </button>
          <button
            type="button"
            className="console-button"
            disabled={!dirty || saving || writing}
            onClick={save}
          >
            {saving ? "Guardando…" : "Guardar"}
          </button>
          {dirty && (
            <button
              type="button"
              className="console-button"
              onClick={() => {
                setParts(latest.doc.parts);
                setSeconds(latest.doc.seconds);
                setMessage(null);
              }}
            >
              Descartar cambios
            </button>
          )}
          {versions.length > 1 && (
            <VersionPicker
              versions={versions}
              onPick={(doc) => {
                setParts(doc.parts);
                setSeconds(doc.seconds);
                setMessage({ tone: "ok", text: "Versión cargada: guardala para volver a ella." });
              }}
            />
          )}
          {message && (
            <p
              role={message.tone === "error" ? "alert" : "status"}
              className={message.tone === "error" ? "text-sm text-ink" : "text-sm text-ink-dim"}
            >
              {message.text}
            </p>
          )}
        </div>
      )}

      {reading && <Teleprompter parts={parts} onClose={closePrompter} />}

      {latest?.doc.request && <AskedOfAi work="recording" text={latest.doc.request} />}
      {!writing && (
        <AskScript editId={editId} hasScript={latest !== null} seconds={seconds} dirty={dirty} />
      )}
    </section>
  );
}

/** What helps the edit when recording: the words behind the person, the split screen (C7, C8). */
function RecordingTips() {
  return (
    <details className="max-w-[70ch] rounded-md border border-bezel bg-panel px-4 py-3 text-sm">
      <summary className="cursor-pointer text-ink-dim">Consejos para grabar</summary>
      <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-ink">
        <li>Dejá aire arriba de la cabeza: ahí van las palabras gigantes.</li>
        <li>Mejor delante de una pared lisa y clara, con luz de frente y no detrás tuyo.</li>
        <li>Apoyá el celular a la altura de los ojos, que no se mueva.</li>
        <li>Si te equivocás, hacé una pausa y repetí la frase entera: la mala se saca sola.</li>
        <li>Si hablás de un producto, tenelo en la mano y mostralo cerca de la cara.</li>
        <li>
          Filmá aparte tomas cortas de lo que contás. En horizontal entran casi enteras en la
          pantalla partida.
        </li>
        <li>
          Si querés cambiar de lugar, grabá otro video: podés subir hasta {EDIT_RECORDINGS_MAX}, en
          el orden en que van.
        </li>
      </ul>
    </details>
  );
}

/** Each part in its own box, with how long it all takes to say and what to look at. */
function ScriptEditor({
  parts,
  seconds,
  onChange,
  context,
  disabled,
}: {
  parts: ScriptPart[];
  seconds: number;
  onChange: (parts: ScriptPart[]) => void;
  context: { brief: string; facts: string };
  disabled: boolean;
}) {
  const labels = scriptPartLabels(parts);
  const spoken = recordingScriptSpoken(parts);
  const length = scriptLengthProblem({ seconds, parts });
  const problems = [...checkRecordingScript(parts, context), ...(length ? [length] : [])];
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-3">
        {parts.map((part, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move; the place is the part.
          <li key={i} className="flex flex-col gap-1">
            <label htmlFor={`script-part-${i}`} className="plate-text text-ink-dim">
              {labels[i]}
            </label>
            <textarea
              id={`script-part-${i}`}
              className="console-field w-full text-base leading-relaxed"
              rows={Math.max(2, Math.ceil(part.text.length / 70))}
              maxLength={MAX_SCRIPT_PART_CHARS}
              lang="es"
              spellCheck
              disabled={disabled}
              value={part.text}
              onChange={(event) =>
                onChange(parts.map((p, j) => (j === i ? { ...p, text: event.target.value } : p)))
              }
            />
          </li>
        ))}
      </ol>
      <p className="timecode text-sm text-ink-dim">
        Unos {spokenSeconds(spoken)} s de {seconds} s · {spoken.split(/\s+/).filter(Boolean).length}{" "}
        palabras
      </p>
      {problems.length > 0 && (
        <ul className="flex flex-col gap-1 border-l border-tally-amber pl-3 text-sm text-ink">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function VersionPicker({
  versions,
  onPick,
}: {
  versions: readonly ScriptVersion[];
  onPick: (doc: RecordingScriptDoc) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-ink-dim">
      Ver otra versión
      <select
        id={id}
        className="console-field text-sm"
        value=""
        onChange={(event) => {
          const picked = versions.find((v) => v.version === Number(event.target.value));
          if (picked) onPick(picked.doc);
        }}
      >
        <option value="" disabled>
          Elegí…
        </option>
        {[...versions].reverse().map((v) => (
          <option key={v.version} value={v.version}>
            Versión {v.version} · {v.byHand ? "a mano" : "IA"} · {v.when}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A new script, or a change of the current one (with a note). */
function AskScript({
  editId,
  hasScript,
  seconds,
  dirty,
}: {
  editId: string;
  hasScript: boolean;
  seconds: number;
  dirty: boolean;
}) {
  const [state, action, pending] = useActionState(writeScriptAction, idle);
  const [note, setNote] = useState("");
  const noteId = useId();
  const changing = hasScript && note.trim() !== "";
  return (
    <form action={action} className="flex flex-col gap-3 rounded-md border border-bezel p-3">
      <input type="hidden" name="editId" value={editId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="plate-text mb-2 text-ink-dim">Cuánto dura</legend>
        <div className="segmented">
          {RECORDING_SCRIPT_SECONDS.map((s) => (
            <label key={s}>
              <input type="radio" name="seconds" value={s} defaultChecked={s === seconds} />
              {s} s
            </label>
          ))}
        </div>
      </fieldset>
      <label htmlFor={noteId} className="plate-text text-ink-dim">
        {hasScript
          ? "Qué cambiarle (vacío: escribe uno nuevo)"
          : "Algo que quieras que tenga (opcional)"}
      </label>
      <textarea
        id={noteId}
        name="note"
        rows={2}
        lang="es"
        maxLength={MAX_SCRIPT_NOTE_CHARS}
        className="console-field w-full text-sm"
        placeholder={
          hasScript
            ? "Ej.: más directo, sin la parte del envío."
            : "Ej.: que arranque con el precio."
        }
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {changing && dirty && (
        <p className="text-sm text-ink-faint">
          La IA parte del último guion guardado: guardá antes tus cambios.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="console-button console-button-primary" disabled={pending}>
          {pending
            ? "Pidiendo…"
            : changing
              ? "Pedir el cambio"
              : hasScript
                ? "Escribir otro"
                : "Escribir el guion"}
        </button>
        {state.status === "error" && (
          <p role="alert" className="text-sm text-ink">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}

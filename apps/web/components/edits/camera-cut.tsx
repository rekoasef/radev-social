"use client";

import {
  type CameraPlanDoc,
  cameraCaptionsOf,
  phraseRange,
  SPELLING_MAX,
  setWordsKept,
  spellWord,
  toggleStrong,
} from "@radev/video";
import { CameraVideo, cameraVideoFrames, cameraVideoSize } from "@radev/video/render/camera";
import type { PlayerRef } from "@remotion/player";
import { Redo2, Save, TriangleAlert, Undo2 } from "lucide-react";
import { type RefObject, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { restoreCameraPlanAction, saveCameraPlanAction } from "@/app/(panel)/edits/actions";
import {
  type CameraCutSource,
  type CameraCutView,
  type CameraPhrase,
  type CameraWord,
  cameraCutView,
} from "@/lib/camera-cut";
import { AskAi, PanelSection, Slider, Toggle } from "./edit-panels";
import { StudioPlayer } from "./edit-player";
import type { EditorMessage } from "./editor-model";
import { usePlayerFrame, useWide } from "./use-editor-hooks";
import { useHistory } from "./use-history";

// An on-camera cut (ADR 0037, C2 and C3): it plays with the recording's own voice, the takes over it
// and the captions word by word. On a computer it is changed from its text: take words out or bring
// them back, write one another way and mark the strong one; «Guardar» keeps a version. On a phone,
// it is watched and changed by asking the AI.

const seconds = (n: number) => n.toFixed(1).replace(".", ",");

type Selection = { anchor: number; focus: number } | null;

export function CameraCut({ editId, source }: { editId: string; source: CameraCutSource }) {
  const history = useHistory<CameraPlanDoc>(source.plan);
  const plan = history.present;
  const [saved, setSaved] = useState({ version: source.planVersion, plan: source.plan });
  const dirty = plan !== saved.plan;

  // A new version came from the server (the AI, another tab or «Volver a esta») and there is
  // nothing unsaved here: start from it.
  if (source.planVersion !== saved.version && !dirty) {
    setSaved({ version: source.planVersion, plan: source.plan });
    history.reset(source.plan);
  }

  const view = useMemo(() => cameraCutView(source, plan), [source, plan]);
  const wide = useWide();
  const playerRef = useRef<PlayerRef>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [message, setMessage] = useState<EditorMessage>(null);
  const [saving, startSaving] = useTransition();

  const change = (next: (p: CameraPlanDoc) => CameraPlanDoc, merge?: string) => {
    setMessage(null);
    history.apply(next, merge);
  };

  /** Takes out or brings back the selected words (or a whole phrase). */
  const keep = (range: { first: number; last: number }, value: boolean) => {
    const result = setWordsKept(plan, source.transcript, range, value);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.message });
      return;
    }
    history.apply(() => result.plan);
    setMessage(
      result.droppedCovers > 0
        ? {
            tone: "ok",
            text: `${result.droppedCovers === 1 ? "Salió una toma de apoyo" : `Salieron ${result.droppedCovers} tomas de apoyo`}: iba sobre palabras que sacaste.`,
          }
        : null,
    );
  };

  const save = () =>
    startSaving(async () => {
      const result = await saveCameraPlanAction({ editId, baseVersion: saved.version, plan });
      if (!result.ok) {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      setSaved({ version: result.version, plan });
      setMessage({ tone: "ok", text: `Guardado como versión ${result.version}.` });
    });

  const restore = (version: number) =>
    startSaving(async () => {
      const result = await restoreCameraPlanAction({ editId, baseVersion: saved.version, version });
      setMessage(
        result.ok
          ? {
              tone: "ok",
              text: `Volviste a la versión ${version} (guardada como ${result.version}).`,
            }
          : { tone: "error", text: result.message },
      );
    });

  const range = selection
    ? {
        first: Math.min(selection.anchor, selection.focus),
        last: Math.max(selection.anchor, selection.focus),
      }
    : null;

  // Keys: Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y), Ctrl+S, Supr takes out what is selected and Escape lets
  // it go. Inside a field, the field's own keys.
  const keys = useRef({ dirty, saving, save, undo: history.undo, redo: history.redo, range, keep });
  useEffect(() => {
    keys.current = { dirty, saving, save, undo: history.undo, redo: history.redo, range, keep };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const e = keys.current;
      const key = event.key.toLowerCase();
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && key === "s") {
        event.preventDefault();
        if (e.dirty && !e.saving) e.save();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (ctrl && key === "z" && !event.shiftKey) {
        event.preventDefault();
        e.undo();
      } else if (ctrl && ((key === "z" && event.shiftKey) || key === "y")) {
        event.preventDefault();
        e.redo();
      } else if (!ctrl && (key === "delete" || key === "backspace") && e.range) {
        event.preventDefault();
        e.keep(e.range, false);
      } else if (key === "escape") {
        setSelection(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!view) {
    return (
      <p className="text-sm text-tally-red">
        Falta la grabación de este corte. Volvé a subirla o pedile a la IA un corte nuevo.
      </p>
    );
  }
  if (wide === null) return <div className="h-96" aria-busy />;
  if (!wide) return <CameraPhone editId={editId} view={view} playerRef={playerRef} />;

  const captions = cameraCaptionsOf(plan, source.edit.format);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex flex-col gap-5 lg:sticky lg:top-24 lg:self-start">
        <CameraPlayer view={view} playerRef={playerRef} />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="studio-secondary h-8"
            onClick={history.undo}
            disabled={!history.canUndo}
            title="Deshacer (Ctrl+Z)"
          >
            <Undo2 size={15} aria-hidden />
            <span className="sr-only">Deshacer</span>
          </button>
          <button
            type="button"
            className="studio-secondary h-8"
            onClick={history.redo}
            disabled={!history.canRedo}
            title="Rehacer (Ctrl+Shift+Z)"
          >
            <Redo2 size={15} aria-hidden />
            <span className="sr-only">Rehacer</span>
          </button>
          <button
            type="button"
            className="studio-primary h-8"
            onClick={save}
            disabled={!dirty || saving}
            title="Guardar (Ctrl+S)"
          >
            <Save size={15} aria-hidden />
            {saving ? "Guardando…" : "Guardar"}
          </button>
          <span className="text-xs text-ink-dim">
            {dirty ? "Cambios sin guardar" : `Versión ${saved.version}`}
          </span>
        </div>
        {message && (
          <p
            role="status"
            className={`text-sm ${message.tone === "error" ? "text-tally-red" : "text-ink-dim"}`}
          >
            {message.text}
          </p>
        )}
        {view.problems.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-tally-amber">
            {view.problems.map((problem) => (
              <li key={problem} className="flex items-start gap-2">
                <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
                {problem}
              </li>
            ))}
          </ul>
        )}
        <PanelSection title="Subtítulos">
          <Toggle
            checked={captions.show}
            onChange={(show) => change((p) => ({ ...p, captions: { ...captions, show } }))}
          >
            Palabra por palabra; la que se dice, en el color de la marca, y la fuerte en caja
          </Toggle>
          {captions.show && (
            <CaptionControls
              captions={captions}
              onChange={(next, merge) => change((p) => ({ ...p, captions: next }), merge)}
            />
          )}
        </PanelSection>
        <CameraVersions
          versions={source.versions}
          current={saved.version}
          disabled={saving || dirty}
          onRestore={restore}
        />
      </div>

      <div className="flex flex-col gap-6">
        <Doubts doubts={view.doubts} />
        <TranscriptEditor
          view={view}
          plan={plan}
          range={range}
          playerRef={playerRef}
          onSelect={setSelection}
          onKeep={keep}
          onStrong={(id) => change((p) => toggleStrong(p, source.transcript, id))}
          onSpell={(id, text) =>
            change((p) => spellWord(p, source.transcript, id, text), `spell-${id}`)
          }
          wholePhrase={(id) => phraseRange(source.transcript, id)}
        />
        <Removed removed={view.removed} />
        <AskAi
          editId={editId}
          dirty={dirty}
          placeholder="Ej.: más corto, sacá la parte del precio y dejá la segunda vez que explica el logo."
        />
      </div>
    </div>
  );
}

function CameraPlayer({
  view,
  playerRef,
}: {
  view: CameraCutView;
  playerRef: RefObject<PlayerRef | null>;
}) {
  return (
    <div className="flex flex-col gap-2">
      <StudioPlayer
        component={CameraVideo}
        props={view.player}
        frames={cameraVideoFrames(view.player)}
        size={cameraVideoSize(view.player.format)}
        playerRef={playerRef}
      />
      <p className="text-sm text-ink-dim">
        Quedan {seconds(view.seconds)} s de los {seconds(view.recordingSeconds)} que grabaste.
      </p>
    </div>
  );
}

function CaptionControls({
  captions,
  onChange,
}: {
  captions: ReturnType<typeof cameraCaptionsOf>;
  onChange: (next: ReturnType<typeof cameraCaptionsOf>, merge?: string) => void;
}) {
  const sizeId = useId();
  return (
    <>
      <Slider
        label="Altura"
        value={Math.round(captions.y * 100)}
        min={5}
        max={95}
        onChange={(v) => onChange({ ...captions, y: v / 100 }, "captions-y")}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={sizeId} className="studio-label">
          Tamaño
        </label>
        <select
          id={sizeId}
          value={captions.size}
          onChange={(e) =>
            onChange({ ...captions, size: e.currentTarget.value as typeof captions.size })
          }
          className="studio-field"
        >
          <option value="small">Chicos</option>
          <option value="medium">Medianos</option>
          <option value="large">Grandes</option>
        </select>
      </div>
    </>
  );
}

function CameraVersions({
  versions,
  current,
  disabled,
  onRestore,
}: {
  versions: CameraCutSource["versions"];
  current: number;
  disabled: boolean;
  onRestore: (version: number) => void;
}) {
  if (versions.length < 2) return null;
  return (
    <PanelSection
      title="Versiones"
      aside={<span className="timecode text-xs text-ink-faint">{versions.length}</span>}
    >
      <ol className="flex flex-col gap-1">
        {[...versions].reverse().map((v) => (
          <li
            key={v.version}
            className={`flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-sm ${v.version === current ? "bg-panel-raised" : ""}`}
          >
            <span className="flex flex-col">
              <span className="text-ink">
                <span className="timecode">v{v.version}</span> · {v.byHand ? "a mano" : "de la IA"}
              </span>
              <span className="timecode text-xs text-ink-faint">{v.when}</span>
            </span>
            {v.version === current ? (
              <span className="text-xs text-ink-dim">la actual</span>
            ) : (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                disabled={disabled}
                onClick={() => onRestore(v.version)}
              >
                Volver a esta
              </button>
            )}
          </li>
        ))}
      </ol>
    </PanelSection>
  );
}

/** The word being said: the last one that stayed and started at or before the frame. */
function spokenWord(phrases: readonly CameraPhrase[], frame: number): number | null {
  let spoken: number | null = null;
  let at = -1;
  for (const phrase of phrases) {
    for (const word of phrase.words) {
      if (word.frame !== null && word.frame <= frame && word.frame >= at) {
        spoken = word.id;
        at = word.frame;
      }
    }
  }
  return spoken;
}

function TranscriptEditor({
  view,
  plan,
  range,
  playerRef,
  onSelect,
  onKeep,
  onStrong,
  onSpell,
  wholePhrase,
}: {
  view: CameraCutView;
  plan: CameraPlanDoc;
  range: { first: number; last: number } | null;
  playerRef: RefObject<PlayerRef | null>;
  onSelect: (selection: Selection) => void;
  onKeep: (range: { first: number; last: number }, keep: boolean) => void;
  onStrong: (id: number) => void;
  onSpell: (id: number, text: string) => void;
  wholePhrase: (id: number) => { first: number; last: number } | null;
}) {
  const { frame, playing } = usePlayerFrame(playerRef);
  const spoken = playing ? spokenWord(view.phrases, frame) : null;
  const words = useMemo(() => view.phrases.flatMap((p) => p.words), [view.phrases]);
  const selected = range ? words.filter((w) => w.id >= range.first && w.id <= range.last) : [];
  const single = selected.length === 1 ? selected[0] : undefined;
  const spellId = useId();
  const anchor = useRef<number | null>(null);

  const pick = (word: CameraWord, extend: boolean) => {
    if (extend && anchor.current !== null) {
      onSelect({ anchor: anchor.current, focus: word.id });
      return;
    }
    anchor.current = word.id;
    onSelect({ anchor: word.id, focus: word.id });
    if (word.frame !== null) {
      playerRef.current?.pause();
      playerRef.current?.seekTo(word.frame);
    }
  };

  const play = (from: number | null) => {
    if (from === null) return;
    playerRef.current?.seekTo(from);
    playerRef.current?.play();
  };

  return (
    <PanelSection
      title="Lo que se dice"
      aside={<span className="text-xs text-ink-faint">{plan.pieces.length} pedazos</span>}
    >
      <p className="text-sm text-ink-dim">
        {view.idea} Tocá una palabra para elegirla, con Shift un tramo; Supr lo saca. Lo tachado no
        está en el video.
      </p>
      {view.request && <p className="text-sm text-ink-dim">Le pediste: «{view.request}»</p>}

      <div
        className="sticky top-16 z-10 flex min-h-11 flex-wrap items-center gap-2 rounded-md border border-bezel bg-panel-raised px-3 py-2 text-sm"
        aria-live="polite"
      >
        {range && selected.length > 0 ? (
          <>
            <span className="max-w-full truncate text-ink">
              «{selected.map((w) => w.text).join(" ")}»
            </span>
            {selected.some((w) => w.kept) && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                onClick={() => onKeep(range, false)}
              >
                Sacar
              </button>
            )}
            {selected.some((w) => !w.kept) && (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                onClick={() => onKeep(range, true)}
              >
                Recuperar
              </button>
            )}
            {single?.kept && (
              <>
                <button
                  type="button"
                  className="studio-secondary h-7 text-xs"
                  aria-pressed={single.strong}
                  onClick={() => onStrong(single.id)}
                >
                  {single.strong ? "Ya no es la fuerte" : "Palabra fuerte"}
                </button>
                <label htmlFor={spellId} className="sr-only">
                  Cómo se escribe en los subtítulos
                </label>
                <input
                  id={spellId}
                  key={single.id}
                  defaultValue={single.text}
                  maxLength={SPELLING_MAX}
                  lang="es"
                  onChange={(e) => onSpell(single.id, e.currentTarget.value)}
                  className="studio-field h-7 w-36 text-xs"
                />
                {single.text !== single.heard && (
                  <span className="text-xs text-ink-faint">Se oyó «{single.heard}»</span>
                )}
              </>
            )}
            <button
              type="button"
              className="ml-auto text-xs text-ink-dim hover:text-ink"
              onClick={() => onSelect(null)}
            >
              Soltar
            </button>
          </>
        ) : (
          <span className="text-ink-faint">Nada elegido.</span>
        )}
      </div>

      <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
        {view.phrases.map((phrase) => {
          const kept = phrase.words.some((w) => w.kept);
          const start = phrase.words.find((w) => w.frame !== null)?.frame ?? null;
          return (
            <li
              key={phrase.first}
              className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5 text-sm"
            >
              <button
                type="button"
                className="timecode text-left text-xs leading-6 text-ink-faint hover:text-ink disabled:hover:text-ink-faint"
                onClick={() => play(start)}
                disabled={start === null}
                title={start === null ? "No está en el video" : "Escuchar desde acá"}
              >
                {phrase.at}
              </button>
              <span className="flex flex-wrap gap-x-1 leading-6">
                {phrase.words.map((word) => {
                  const chosen = range !== null && word.id >= range.first && word.id <= range.last;
                  return (
                    <button
                      key={word.id}
                      type="button"
                      aria-pressed={chosen}
                      onClick={(e) => pick(word, e.shiftKey)}
                      title={word.text !== word.heard ? `Se oyó «${word.heard}»` : undefined}
                      className={[
                        "rounded-sm px-0.5",
                        word.kept ? "text-ink" : "text-ink-faint line-through",
                        word.strong
                          ? "font-semibold underline decoration-2 underline-offset-4"
                          : "",
                        word.text !== word.heard ? "decoration-dotted" : "",
                        chosen ? "bg-tally-amber/25" : "hover:bg-panel-raised",
                        word.id === spoken ? "outline outline-1 outline-tally-amber" : "",
                      ].join(" ")}
                    >
                      {word.text}
                    </button>
                  );
                })}
              </span>
              <button
                type="button"
                className="text-xs text-ink-dim hover:text-ink"
                onClick={() => {
                  const whole = wholePhrase(phrase.first);
                  if (whole) onKeep(whole, !kept);
                }}
              >
                {kept ? "Sacar la frase" : "Recuperar"}
              </button>
            </li>
          );
        })}
      </ol>
    </PanelSection>
  );
}

function Doubts({ doubts }: { doubts: string[] }) {
  if (doubts.length === 0) return null;
  return (
    <section aria-labelledby="doubts-heading" className="flex flex-col gap-2">
      <h3
        id="doubts-heading"
        className="flex items-center gap-2 text-sm font-medium text-tally-amber"
      >
        <TriangleAlert size={15} aria-hidden />
        Para revisar
      </h3>
      <ul className="flex flex-col gap-1 text-sm text-ink">
        {doubts.map((doubt) => (
          <li key={doubt}>{doubt}</li>
        ))}
      </ul>
    </section>
  );
}

function Removed({ removed }: { removed: string[] }) {
  if (removed.length === 0) return null;
  return (
    <PanelSection title="Lo que sacó la IA">
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
        {removed.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </PanelSection>
  );
}

/** On a phone: watch the cut, read what stayed and ask the AI. */
function CameraPhone({
  editId,
  view,
  playerRef,
}: {
  editId: string;
  view: CameraCutView;
  playerRef: RefObject<PlayerRef | null>;
}) {
  return (
    <div className="flex flex-col gap-6">
      <CameraPlayer view={view} playerRef={playerRef} />
      <Doubts doubts={view.doubts} />
      <section aria-labelledby="kept-heading" className="flex flex-col gap-2">
        <h3 id="kept-heading" className="studio-heading">
          Lo que quedó
        </h3>
        <p className="text-sm text-ink-dim">{view.idea}</p>
        {view.request && <p className="text-sm text-ink-dim">Le pediste: «{view.request}»</p>}
        <ol className="divide-y divide-bezel rounded-md border border-bezel bg-panel">
          {view.lines.map((line) => (
            <li key={line.frame}>
              <button
                type="button"
                onClick={() => {
                  playerRef.current?.seekTo(line.frame);
                  playerRef.current?.play();
                }}
                className="grid w-full grid-cols-[3rem_minmax(0,1fr)] gap-3 px-4 py-2.5 text-left text-sm hover:bg-panel-raised"
              >
                <span className="timecode text-xs leading-5 text-ink-faint">{line.at}</span>
                <span className="flex flex-col gap-1">
                  <span className="text-ink">{line.text}</span>
                  {line.covers.map((cover) => (
                    <span key={cover.words} className="text-xs text-ink-dim">
                      <span className="timecode">{cover.ref}</span> en «{cover.words}»:{" "}
                      {cover.shows}
                      {cover.related && " (algo relacionado, no lo mismo)"}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
      <AskAi
        editId={editId}
        dirty={false}
        placeholder="Ej.: más corto, sacá la parte del precio y dejá la segunda vez que explica el logo."
      />
      <Removed removed={view.removed} />
      <p className="text-sm text-ink-dim">
        Para cambiar el corte a mano (sacar o recuperar frases, corregir palabras), abrilo en la
        computadora.
      </p>
    </div>
  );
}

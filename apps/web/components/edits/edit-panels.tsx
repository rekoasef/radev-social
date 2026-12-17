"use client";

import { captionsOf, EDIT_FPS, editVoiceTexts, MAX_SCENES, nearestFrame } from "@radev/video";
import { Plus, TriangleAlert } from "lucide-react";
import { type ReactNode, useActionState, useId } from "react";
import {
  askAiAction,
  type EditActionState,
  exportEditAction,
  makeVoiceAction,
} from "@/app/(panel)/(studio)/edits/actions";
import { SaveAsGuide } from "@/components/guides/save-as-guide";
import type { EditCutView } from "@/lib/edit-cut";
import { BackToUploadButton } from "./edit-controls";
import { clock, discardedReasons, type Editor, type Plan, type VoiceState } from "./editor-model";

// The panels of the editor's left column (ADR 0037, like CapCut): the material to drag into the
// timeline, the texts, the audio and the voice, the captions, the end card, what the AI did and
// asks, and the versions. The phone view uses some of them too.

const idle: EditActionState = { status: "idle" };

/** A dragged file of the material, for the timeline's video track. */
export const ASSET_DRAG = "application/x-edit-asset";

export function PanelSection({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="studio-heading">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Slider({
  label,
  value,
  onChange,
  min = 0,
  max = 100,
  suffix = "%",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  suffix?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="studio-label">
          {label}
        </label>
        <span className="timecode text-xs text-ink-dim">
          {value}
          {suffix}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="w-full accent-[var(--color-ink)]"
      />
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex items-start gap-2 text-sm text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
        className="mt-0.5 accent-[var(--color-ink)]"
      />
      <span>{children}</span>
    </label>
  );
}

/**
 * «Material»: every take and photo, in the cut or not. Dragged to the video track (or with «+»,
 * after the selected scene) it becomes a new scene.
 */
export function MaterialPanel({ editor }: { editor: Editor }) {
  const { cut, plan } = editor;
  const reasons = discardedReasons(plan.discarded);
  const uses = new Map<string, number>();
  for (const s of plan.scenes) uses.set(s.asset, (uses.get(s.asset) ?? 0) + 1);
  const assets = Object.values(cut.assets).sort((a, b) =>
    a.ref.localeCompare(b.ref, "es", { numeric: true }),
  );
  const full = plan.scenes.length >= MAX_SCENES;
  return (
    <PanelSection
      title="Material"
      aside={<span className="timecode text-xs text-ink-faint">{assets.length}</span>}
    >
      <p className="text-xs text-ink-dim">
        Arrastrá una toma o una foto a la pista de video para sumarla como escena, o tocá «+» para
        ponerla después de la escena elegida.
      </p>
      {full && (
        <p className="text-xs text-tally-amber">
          Llegaste a {MAX_SCENES} escenas: borrá una para sumar otra.
        </p>
      )}
      <ul className="grid grid-cols-2 gap-2">
        {assets.map((asset) => {
          const thumb = nearestFrame(
            asset.frames,
            asset.kind === "video" ? Math.min(1, (asset.seconds ?? 0) / 2) : 0,
          );
          const used = uses.get(asset.ref) ?? 0;
          const reason = reasons[asset.ref];
          return (
            <li key={asset.ref} className="flex flex-col gap-1">
              {/* biome-ignore lint/a11y/noStaticElementInteractions: dragged with the mouse; the keyboard way is its «+» */}
              <div
                draggable={!full}
                onDragStart={(event) => {
                  event.dataTransfer.setData(ASSET_DRAG, asset.ref);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                className={`group relative aspect-video overflow-hidden rounded-sm border bg-black ${used ? "border-bezel-strong" : "border-bezel"} ${full ? "" : "cursor-grab active:cursor-grabbing"}`}
                title={reason ? `La IA la dejó afuera: ${reason}` : undefined}
              >
                {thumb ? (
                  // biome-ignore lint/performance/noImgElement: a private file served with the session
                  <img
                    src={thumb.url}
                    alt=""
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                ) : null}
                <span className="timecode absolute right-1 bottom-1 rounded-sm bg-black/75 px-1 text-[11px] text-ink">
                  {asset.kind === "video" ? clock(asset.seconds ?? 0) : "foto"}
                </span>
                <span className="timecode absolute top-1 left-1 rounded-sm bg-black/75 px-1 text-[11px] text-ink">
                  {asset.ref}
                </span>
                <button
                  type="button"
                  className="studio-icon absolute top-1 right-1 h-6 min-w-6 bg-black/75 p-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Sumar ${asset.ref} después de la escena ${editor.index + 1}`}
                  disabled={full}
                  onClick={() => editor.insert(asset.ref, editor.index + 1)}
                >
                  <Plus size={14} />
                </button>
              </div>
              <span
                className={`text-[11px] ${used ? "text-ink-dim" : reason ? "text-ink-faint" : "text-ink-faint"}`}
              >
                {used
                  ? `En el corte${used > 1 ? ` (${used} veces)` : ""}`
                  : reason
                    ? "La IA la dejó afuera"
                    : "Sin usar"}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-bezel pt-3">
        <p className="mb-2 text-xs text-ink-dim">
          ¿Te falta una toma? Subila: el material se prepara de nuevo y la IA rehace el corte.
          {editor.dirty ? " Guardá antes tus cambios." : ""}
        </p>
        <BackToUploadButton editId={editor.editId} label="Subir más material" />
      </div>
    </PanelSection>
  );
}

/** «Texto»: a new text where the playhead is, and every text of the video to jump to it. */
export function TextsPanel({ editor }: { editor: Editor }) {
  const { plan, starts } = editor;
  const lastHidden = plan.end !== null;
  return (
    <PanelSection title="Textos en pantalla">
      <button type="button" className="studio-secondary justify-center" onClick={editor.addText}>
        <Plus size={15} /> Agregar texto en el cursor
      </button>
      <p className="text-xs text-ink-dim">
        Se edita a la derecha y se mueve arrastrando el cuadrado blanco sobre el video.
        {lastHidden ? " En la última escena no se ve: la tapa la placa final." : ""}
      </p>
      <ol className="flex flex-col gap-1">
        {plan.scenes.flatMap((scene, i) =>
          (scene.texts ?? []).map((text) => {
            const id = text.id ?? text.text;
            const selected = editor.selectedTextId === id;
            return (
              <li key={`${scene.id}-${id}`}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    editor.selectText(
                      scene.id ?? String(i),
                      id,
                      (starts[i] ?? 0) + Math.round(text.from * EDIT_FPS) + 6,
                    )
                  }
                  className={`flex w-full items-baseline gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-panel-raised ${selected ? "bg-bezel" : ""}`}
                >
                  <span className="timecode shrink-0 text-xs text-ink-faint">E{i + 1}</span>
                  <span className="truncate text-ink">{text.text || "(vacío)"}</span>
                </button>
              </li>
            );
          }),
        )}
      </ol>
      {plan.scenes.every((s) => (s.texts ?? []).length === 0) && (
        <p className="text-sm text-ink-dim">El video no tiene textos todavía.</p>
      )}
    </PanelSection>
  );
}

/** «Audio»: the music's and the voice's volume, whether the music goes down, and the voice. */
export function AudioPanel({ editor }: { editor: Editor }) {
  const { plan, cut } = editor;
  const voice = cut.context.voice;
  const duck = plan.audio?.duck ?? true;
  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="Música">
        {plan.music.asset === null && (
          <p className="text-xs text-ink-dim">
            No subiste música: suena una de fondo hecha por el estudio.
          </p>
        )}
        <Slider
          label="Volumen de la música"
          value={Math.round(plan.music.volume * 100)}
          onChange={(v) =>
            editor.apply((p) => ({ ...p, music: { ...p.music, volume: v / 100 } }), "music-volume")
          }
        />
        {voice !== "none" && (
          <Toggle
            checked={duck}
            onChange={(checked) =>
              editor.apply((p) => ({ ...p, audio: { ...p.audio, duck: checked } }))
            }
          >
            Bajar la música cuando habla la voz
          </Toggle>
        )}
      </PanelSection>
      {voice !== "none" && (
        <PanelSection title={voice === "uploaded" ? "Tu voz" : "La voz"}>
          <Slider
            label="Volumen de la voz"
            value={Math.round((plan.audio?.voice ?? 1) * 100)}
            onChange={(v) =>
              editor.apply(
                (p) => ({ ...p, audio: { duck: p.audio?.duck ?? true, voice: v / 100 } }),
                "voice-volume",
              )
            }
          />
          <VoicePanel
            editId={editor.editId}
            source={voice}
            state={editor.voiceState}
            characters={editVoiceTexts(plan).join(" ").length}
            dirty={editor.dirty}
          />
        </PanelSection>
      )}
      <p className="text-xs text-ink-dim">
        El sonido de cada toma se elige en su escena (a la derecha).
      </p>
    </div>
  );
}

/**
 * «Generar voz» (E6): ElevenLabs reads the saved narration (paid) and the scenes where it does not
 * fit get longer by themselves. With the client's recording, «Preparar la voz» listens to it (free)
 * for the captions.
 */
export function VoicePanel({
  editId,
  source,
  state,
  characters,
  dirty,
}: {
  editId: string;
  source: EditCutView["context"]["voice"];
  state: VoiceState;
  characters: number;
  dirty: boolean;
}) {
  const [result, action, pending] = useActionState(makeVoiceAction, idle);
  if (source === "none") return null;
  const own = source === "uploaded";
  const text = own
    ? state === "ready"
      ? "Tu audio ya está escuchado: los subtítulos salen de ahí."
      : "Tu audio ya suena. «Preparar la voz» lo escucha (gratis) para armar los subtítulos palabra por palabra."
    : state === "ready"
      ? "La voz está al día con el relato. Si cambiás lo que dice una escena, hay que generarla de nuevo."
      : state === "stale"
        ? `Cambiaste el relato después de generar la voz. Generarla de nuevo paga unos ${characters} caracteres de ElevenLabs.`
        : `Generar la voz paga unos ${characters} caracteres de ElevenLabs. Las escenas donde no entre el relato se alargan solas.`;
  const show = own ? state !== "ready" : state !== "ready" && characters > 0;
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="editId" value={editId} />
      <p className="text-sm text-ink">{text}</p>
      {!own && characters === 0 && (
        <p className="text-sm text-tally-amber">Ninguna escena tiene relato todavía.</p>
      )}
      {show && dirty && (
        <p className="text-sm text-tally-amber">
          La voz sale de la última versión guardada: guardá antes tus cambios.
        </p>
      )}
      {show && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="studio-secondary" disabled={pending || dirty}>
            {pending ? "Enviando…" : own ? "Preparar la voz" : "Generar voz"}
          </button>
          {result.status === "error" && (
            <p role="alert" className="text-sm text-tally-red">
              {result.message}
            </p>
          )}
        </div>
      )}
    </form>
  );
}

/** Word-by-word captions: whether they show, how high and how big. */
export function CaptionsPanel({ editor }: { editor: Editor }) {
  const { plan, cut } = editor;
  const format = cut.player.format;
  const voice = cut.context.voice;
  const sizeId = useId();
  if (voice === "none") {
    return (
      <PanelSection title="Subtítulos">
        <p className="text-sm text-ink-dim">Este video va sin voz: no lleva subtítulos.</p>
      </PanelSection>
    );
  }
  const captions = captionsOf(plan, format, voice);
  const set = (change: Partial<typeof captions>, merge?: string) =>
    editor.apply(
      (p) => ({ ...p, captions: { ...captionsOf(p, format, voice), ...change } }),
      merge,
    );
  return (
    <PanelSection title="Subtítulos">
      <Toggle checked={captions.show} onChange={(show) => set({ show })}>
        Palabra por palabra; la que se dice, en el color de la marca
      </Toggle>
      {captions.show && (
        <>
          <Slider
            label="Altura"
            value={Math.round(captions.y * 100)}
            min={5}
            max={95}
            onChange={(v) => set({ y: v / 100 }, "captions-y")}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={sizeId} className="studio-label">
              Tamaño
            </label>
            <select
              id={sizeId}
              value={captions.size}
              onChange={(e) => set({ size: e.currentTarget.value as typeof captions.size })}
              className="studio-field"
            >
              <option value="small">Chicos</option>
              <option value="medium">Medianos</option>
              <option value="large">Grandes</option>
            </select>
          </div>
        </>
      )}
      <p className="text-xs text-ink-dim">
        No se ven sobre la placa final. Salen de la voz: sin voz generada, no hay.
      </p>
    </PanelSection>
  );
}

/** «Placa»: the end card over the last scene. */
export function EndPanel({ editor }: { editor: Editor }) {
  const end = editor.plan.end;
  const titleId = useId();
  const ctaId = useId();
  const set = (next: Plan["end"], merge?: string) =>
    editor.apply((p) => ({ ...p, end: next }), merge);
  return (
    <PanelSection title="Placa final">
      <Toggle checked={end !== null} onChange={(on) => set(on ? { title: "", cta: "" } : null)}>
        Cerrar con una placa (título, botón y logo) sobre la última escena
      </Toggle>
      {end && (
        <>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={titleId} className="studio-label">
              Título
            </label>
            <input
              id={titleId}
              type="text"
              lang="es"
              maxLength={50}
              value={end.title}
              onChange={(e) => set({ ...end, title: e.currentTarget.value }, "end-title")}
              className="studio-field"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ctaId} className="studio-label">
              Botón
            </label>
            <input
              id={ctaId}
              type="text"
              lang="es"
              maxLength={40}
              value={end.cta}
              onChange={(e) => set({ ...end, cta: e.currentTarget.value }, "end-cta")}
              className="studio-field"
            />
          </div>
          <p className="text-xs text-ink-dim">
            Tapa los textos de la última escena: lo que tenga que leerse, ponelo antes.
          </p>
        </>
      )}
    </PanelSection>
  );
}

/** «IA»: what the check saw, the idea, what was asked, the questions and what was left out. */
export function AiPanel({ editor }: { editor: Editor }) {
  const { cut, plan, staleCheck } = editor;
  const doubts = plan.scenes.filter(editor.doubtOf).length;
  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="El control">
        <p
          role="status"
          className={`flex items-start gap-2 text-sm ${cut.checkedVersion === null ? "text-ink-dim" : doubts ? "text-tally-amber" : "text-tally-green"}`}
        >
          {doubts > 0 && <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />}
          {cut.checkedVersion === null
            ? "El control no se pudo hacer en este corte: mirá cada escena con atención."
            : doubts === 0
              ? `Miró cada escena${staleCheck ? ` de la versión ${cut.checkedVersion}` : ""} y no encontró problemas.`
              : `Tiene dudas en ${doubts} ${doubts === 1 ? "escena" : "escenas"}${staleCheck ? ` (de la versión ${cut.checkedVersion}; si ya lo arreglaste, ignoralo)` : ""}. Están marcadas en la línea de tiempo.`}
        </p>
        {plan.scenes.map((scene, i) => {
          const doubt = editor.doubtOf(scene);
          if (!doubt) return null;
          return (
            <button
              key={scene.id ?? i}
              type="button"
              onClick={() => editor.selectScene(scene.id ?? String(i), editor.starts[i] ?? 0)}
              className="rounded-sm border border-tally-amber/40 px-3 py-2 text-left text-sm hover:bg-panel-raised"
            >
              <span className="timecode text-xs text-tally-amber">Escena {i + 1}</span>
              <span className="block text-ink">{doubt.problem}</span>
              <span className="block text-xs text-ink-dim">Se ve: {doubt.seen}</span>
            </button>
          );
        })}
      </PanelSection>
      <AskAi editId={editor.editId} dirty={editor.dirty} />
      <PanelSection title="La idea">
        <p className="text-sm text-ink">{plan.idea}</p>
        {plan.request && (
          <p className="text-sm text-ink-dim">
            Le pediste: «{plan.request}»
            <SaveAsGuide work="takes" text={plan.request} />
          </p>
        )}
      </PanelSection>
      <List title="La IA te pregunta" items={plan.questions} />
      <List title="Lo que pediste y no está en el material" items={plan.missing} />
      <List title="Lo que dejó afuera" items={plan.discarded} />
      <PanelSection title="Tu pedido y tus datos">
        <p className="whitespace-pre-line text-sm text-ink">{cut.context.brief}</p>
        {cut.context.facts && (
          <p className="whitespace-pre-line text-sm text-ink-dim">{cut.context.facts}</p>
        )}
      </PanelSection>
    </div>
  );
}

export function VersionsPanel({ editor }: { editor: Editor }) {
  const { cut, savedVersion, saving, dirty } = editor;
  return (
    <PanelSection
      title="Versiones"
      aside={<span className="timecode text-xs text-ink-faint">{cut.versions.length}</span>}
    >
      {dirty && (
        <p className="text-xs text-ink-dim">Guardá o deshacé tus cambios para volver a otra.</p>
      )}
      <ol className="flex flex-col gap-1">
        {[...cut.versions].reverse().map((v) => (
          <li
            key={v.version}
            className={`flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-sm ${v.version === savedVersion ? "bg-panel-raised" : ""}`}
          >
            <span className="flex flex-col">
              <span className="text-ink">
                <span className="timecode">v{v.version}</span> · {v.byHand ? "a mano" : "de la IA"}
              </span>
              <span className="timecode text-xs text-ink-faint">{v.when}</span>
            </span>
            {v.version === savedVersion ? (
              <span className="text-xs text-ink-dim">la actual</span>
            ) : (
              <button
                type="button"
                className="studio-secondary h-7 text-xs"
                disabled={saving || dirty}
                onClick={() => editor.restore(v.version)}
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

export function List({ title, items }: { title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <PanelSection title={title}>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </PanelSection>
  );
}

/** «Pedirle a la IA»: a note about what to change; the AI redoes the cut from the saved one. */
export function AskAi({
  editId,
  dirty,
  placeholder = "Ej.: más corto, que arranque con la fogata y sacá la escena 4.",
}: {
  editId: string;
  dirty: boolean;
  placeholder?: string;
}) {
  const [state, action, pending] = useActionState(askAiAction, idle);
  const noteId = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="editId" value={editId} />
      <label htmlFor={noteId} className="studio-heading">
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
        placeholder={placeholder}
        className="studio-field text-sm"
      />
      {dirty && (
        <p className="text-sm text-tally-amber">
          La IA parte de la última versión guardada: guardá antes tus cambios.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="studio-secondary" disabled={pending || dirty}>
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

/**
 * «Exportar» (E7): the worker renders the saved cut in high quality; then it is watched, approved
 * and downloaded. Waits for the changes to be saved and for what the checks find.
 */
export function ExportButton({
  editId,
  dirty,
  problems,
}: {
  editId: string;
  dirty: boolean;
  problems: number;
}) {
  const [state, action, pending] = useActionState(exportEditAction, idle);
  const why = dirty
    ? "Guardá tus cambios para exportar."
    : problems > 0
      ? "Para exportar, resolvé lo que falta."
      : "Renderiza el video final en alta para mirarlo, aprobarlo y descargarlo.";
  return (
    <form action={action} className="relative flex items-center gap-2">
      <input type="hidden" name="editId" value={editId} />
      <button
        type="submit"
        className="studio-primary"
        disabled={pending || dirty || problems > 0}
        title={why}
      >
        {pending ? "Enviando…" : "Exportar"}
      </button>
      {state.status === "error" && (
        <p
          role="alert"
          className="absolute top-full right-0 mt-2 w-72 rounded-sm border border-tally-red bg-panel-raised p-2 text-sm text-tally-red"
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

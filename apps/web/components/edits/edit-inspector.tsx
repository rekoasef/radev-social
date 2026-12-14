"use client";

import {
  CENTER,
  type EditFilter,
  type EditFilterPreset,
  type EditPlanScene,
  type EditText,
  type EditTextStyle,
  type EditTransition,
  NO_FILTER,
  sceneFraming,
  sceneSpan,
  sceneTransition,
  sceneVolume,
  setSceneSpeed,
  slideScene,
  trimScene,
} from "@radev/video";
import { ArrowLeft, Plus, TriangleAlert } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Slider, Toggle } from "./edit-panels";
import { clock, type Editor } from "./editor-model";

// The right column of the editor (ADR 0037, like CapCut): what is selected. A scene, in tabs
// (Video, Color, Audio, Texto); a text, its own settings. Every change goes through the editor
// with a merge key, so typing or dragging a slider is one undo step.

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PRESETS: Record<EditFilterPreset, string> = {
  none: "Natural",
  warm: "Cálido",
  cool: "Frío",
  vivid: "Vívido",
  bw: "Blanco y negro",
  cinema: "Cine",
};
const TRANSITIONS: Record<EditTransition, string> = {
  cut: "Corte",
  flash: "Destello",
  fade: "Fundido",
  slide: "Deslizar",
  zoom: "Zoom",
};
const STYLES: Record<EditTextStyle, string> = { title: "Título", chip: "Dato", label: "Cartel" };
const MAX_TEXTS = 8;
const sec = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(".", ",");
const num = (value: string) => {
  const n = Number.parseFloat(value.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

type Tab = "video" | "color" | "audio" | "texts";
const TABS: { id: Tab; label: string }[] = [
  { id: "video", label: "Video" },
  { id: "color", label: "Color" },
  { id: "audio", label: "Audio" },
  { id: "texts", label: "Texto" },
];

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="studio-label">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** A number typed by hand: applied on leaving the field or with Enter. */
function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  placeholder,
  empty = false,
}: {
  label: string;
  value: number | null;
  onCommit: (value: number | null) => void;
  min?: number;
  max?: number;
  placeholder?: string;
  /** An empty field means null. */
  empty?: boolean;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          key={`${label}-${value}`}
          type="number"
          step={0.1}
          min={min}
          max={max}
          placeholder={placeholder}
          defaultValue={value ?? ""}
          onBlur={(e) => {
            const raw = e.currentTarget.value.trim();
            if (raw === "" && empty) {
              if (value !== null) onCommit(null);
              return;
            }
            const n = num(raw);
            if (n !== null && n !== value) onCommit(n);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="studio-field timecode"
        />
      )}
    </Field>
  );
}

export function EditInspector({ editor }: { editor: Editor }) {
  const { scene } = editor;
  const [tab, setTab] = useState<Tab>("video");
  if (!scene) return null;
  const text = editor.selectedTextId
    ? scene.texts?.find((t) => t.id === editor.selectedTextId)
    : undefined;
  if (text) return <TextInspector editor={editor} scene={scene} text={text} />;

  const asset = editor.cut.assets[scene.asset];
  const doubt = editor.doubtOf(scene);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1 border-b border-bezel px-4 pt-3 pb-3">
        <p className="studio-heading">
          Escena <span className="timecode">{editor.index + 1}</span> ·{" "}
          <span className="timecode">{scene.asset}</span>
        </p>
        <p className="text-xs text-ink-dim">
          {asset?.kind === "video"
            ? `Del ${sec(scene.from)} al ${sec(scene.from + sceneSpan(scene))} s de la toma (dura ${sec(asset.seconds ?? 0)} s)`
            : "Una foto"}{" "}
          · <span className="timecode">{clock(scene.seconds)}</span> en el video
        </p>
        {doubt && (
          <p className="mt-1 flex gap-1.5 text-xs text-tally-amber">
            <TriangleAlert size={13} className="mt-px shrink-0" aria-hidden />
            <span>
              {doubt.problem} (se ve: {doubt.seen})
              {editor.staleCheck ? ` · versión ${editor.cut.checkedVersion}` : ""}
            </span>
          </p>
        )}
      </div>
      <div
        role="tablist"
        aria-label="Ajustes de la escena"
        className="flex border-b border-bezel px-2"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${tab === t.id ? "border-ink text-ink" : "border-transparent text-ink-dim hover:text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
        {tab === "video" && <VideoTab editor={editor} scene={scene} />}
        {tab === "color" && <ColorTab editor={editor} scene={scene} />}
        {tab === "audio" && <AudioTab editor={editor} scene={scene} />}
        {tab === "texts" && <TextsTab editor={editor} scene={scene} />}
        {scene.why && tab === "video" && (
          <p className="border-t border-bezel pt-4 text-xs text-ink-dim">
            Por qué la eligió la IA: {scene.why}
          </p>
        )}
      </div>
    </div>
  );
}

type TabProps = { editor: Editor; scene: EditPlanScene };

function VideoTab({ editor, scene }: TabProps) {
  const asset = editor.cut.assets[scene.asset];
  const video = asset?.kind === "video";
  const seconds = asset?.seconds ?? null;
  const framing = sceneFraming(
    editor.cut.player.format,
    scene,
    asset?.width ?? 0,
    asset?.height ?? 0,
  );
  const position = scene.position ?? CENTER;
  const id = scene.id ?? String(editor.index);
  const set = editor.changeScene;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="Dura (s)"
          value={scene.seconds}
          min={0.5}
          max={30}
          onCommit={(n) => n !== null && set((s) => trimScene(s, "end", n - s.seconds, seconds))}
        />
        {video && (
          <NumberField
            label="Empieza en la toma (s)"
            value={scene.from}
            min={0}
            onCommit={(n) => n !== null && set((s) => slideScene(s, n, seconds))}
          />
        )}
      </div>
      {video && (
        <Field label="Velocidad">
          {() => (
            <div className="flex flex-wrap gap-1.5">
              {SPEEDS.map((speed) => (
                <button
                  key={speed}
                  type="button"
                  aria-pressed={(scene.speed ?? 1) === speed}
                  onClick={() => set((s) => setSceneSpeed(s, speed))}
                  className="studio-chip timecode"
                >
                  {String(speed).replace(".", ",")}×
                </button>
              ))}
            </div>
          )}
        </Field>
      )}
      <Field label="Encuadre">
        {(fieldId) => (
          <select
            id={fieldId}
            value={scene.framing ?? "auto"}
            onChange={(e) => {
              const value = e.currentTarget.value as NonNullable<EditPlanScene["framing"]>;
              set((s) => ({ ...s, framing: value }));
            }}
            className="studio-field"
          >
            <option value="auto">Automático</option>
            <option value="cover">Llenar el cuadro</option>
            <option value="fit">Entera, con fondo</option>
          </select>
        )}
      </Field>
      {framing === "cover" && (
        <div className="flex flex-col gap-3">
          <Slider
            label="Recorte: izquierda — derecha"
            value={Math.round(position.x * 100)}
            onChange={(v) =>
              set((s) => ({ ...s, position: { ...position, x: v / 100 } }), `pos-${id}`)
            }
          />
          <Slider
            label="Recorte: arriba — abajo"
            value={Math.round(position.y * 100)}
            onChange={(v) =>
              set((s) => ({ ...s, position: { ...position, y: v / 100 } }), `pos-${id}`)
            }
          />
        </div>
      )}
      <Field label="Movimiento">
        {(fieldId) => (
          <select
            id={fieldId}
            value={scene.motion ?? "auto"}
            onChange={(e) => {
              const value = e.currentTarget.value as NonNullable<EditPlanScene["motion"]>;
              set((s) => ({ ...s, motion: value }));
            }}
            className="studio-field"
          >
            <option value="auto">Suave</option>
            <option value="in">Acercar</option>
            <option value="out">Alejar</option>
            <option value="none">Quieta</option>
          </select>
        )}
      </Field>
      <Field label="Cómo entra">
        {(fieldId) =>
          editor.index === 0 ? (
            <p id={fieldId} className="text-sm text-ink-dim">
              La primera escena arranca con corte.
            </p>
          ) : (
            <select
              id={fieldId}
              value={sceneTransition(scene, editor.index)}
              onChange={(e) => {
                const transition = e.currentTarget.value as EditTransition;
                set((s) => ({ ...s, transition }));
              }}
              className="studio-field"
            >
              {Object.entries(TRANSITIONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )
        }
      </Field>
    </>
  );
}

function ColorTab({ editor, scene }: TabProps) {
  const id = scene.id ?? String(editor.index);
  const filter = scene.filter ?? NO_FILTER;
  const set = (patch: Partial<EditFilter>, merge?: string) =>
    editor.changeScene((s) => ({ ...s, filter: { ...(s.filter ?? NO_FILTER), ...patch } }), merge);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(PRESETS).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter.preset === value}
            onClick={() => set({ preset: value as EditFilterPreset })}
            className="studio-chip"
          >
            {label}
          </button>
        ))}
      </div>
      <Slider
        label="Brillo"
        value={Math.round(filter.brightness * 100)}
        min={50}
        max={150}
        onChange={(v) => set({ brightness: v / 100 }, `bri-${id}`)}
      />
      <Slider
        label="Contraste"
        value={Math.round(filter.contrast * 100)}
        min={50}
        max={150}
        onChange={(v) => set({ contrast: v / 100 }, `con-${id}`)}
      />
      <Slider
        label="Saturación"
        value={Math.round(filter.saturation * 100)}
        min={0}
        max={200}
        onChange={(v) => set({ saturation: v / 100 }, `sat-${id}`)}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="studio-secondary"
          onClick={() => editor.changeScene((s) => ({ ...s, filter: undefined }))}
          disabled={!scene.filter}
        >
          Quitar el color
        </button>
        <button
          type="button"
          className="studio-secondary"
          onClick={() =>
            editor.apply((p) => ({
              ...p,
              scenes: p.scenes.map((s) => ({ ...s, filter: scene.filter })),
            }))
          }
        >
          Aplicar a todas
        </button>
      </div>
    </>
  );
}

function AudioTab({ editor, scene }: TabProps) {
  const id = scene.id ?? String(editor.index);
  const video = editor.cut.assets[scene.asset]?.kind === "video";
  const voice = editor.cut.context.voice;
  return (
    <>
      {video ? (
        <>
          <Toggle
            checked={scene.keepSound}
            onChange={(keepSound) => editor.changeScene((s) => ({ ...s, keepSound }))}
          >
            Se escucha el sonido de la toma
          </Toggle>
          {scene.keepSound && (
            <Slider
              label="Volumen del sonido"
              value={Math.round(sceneVolume(scene) * 100)}
              onChange={(v) => editor.changeScene((s) => ({ ...s, volume: v / 100 }), `vol-${id}`)}
            />
          )}
        </>
      ) : (
        <p className="text-sm text-ink-dim">Una foto no tiene sonido propio.</p>
      )}
      {voice === "elevenlabs" && (
        <Field label="Relato: lo que dice la voz">
          {(fieldId) => (
            <>
              <textarea
                id={fieldId}
                rows={4}
                lang="es"
                maxLength={200}
                value={scene.say}
                onChange={(e) => {
                  const say = e.currentTarget.value;
                  editor.changeScene((s) => ({ ...s, say }), `say-${id}`);
                }}
                className="studio-field text-sm"
              />
              <span className="text-xs text-ink-dim">
                Si lo cambiás, la voz se genera de nuevo (pestaña Audio, a la izquierda).
              </span>
            </>
          )}
        </Field>
      )}
      {voice === "uploaded" && (
        <p className="text-sm text-ink-dim">
          La voz es tu grabación: suena entera, de punta a punta.
        </p>
      )}
    </>
  );
}

function TextsTab({ editor, scene }: TabProps) {
  const texts = scene.texts ?? [];
  const sceneId = scene.id ?? String(editor.index);
  const last = editor.plan.end !== null && editor.index === editor.plan.scenes.length - 1;
  return (
    <>
      <button
        type="button"
        className="studio-secondary justify-center"
        onClick={editor.addText}
        disabled={texts.length >= MAX_TEXTS}
      >
        <Plus size={15} /> Texto en el cursor
      </button>
      {last && (
        <p className="text-xs text-tally-amber">
          La placa final tapa los textos de esta escena: no se van a ver.
        </p>
      )}
      {texts.length === 0 && <p className="text-sm text-ink-dim">Esta escena no tiene textos.</p>}
      <ul className="flex flex-col gap-1.5">
        {texts.map((text, k) => (
          <li key={text.id ?? k}>
            <button
              type="button"
              onClick={() => editor.selectText(sceneId, text.id ?? String(k))}
              className="flex w-full items-baseline gap-2 rounded-sm border border-bezel px-3 py-2 text-left text-sm hover:border-ink-faint"
            >
              <span className="text-xs text-ink-dim">{STYLES[text.style]}</span>
              <span className="truncate text-ink">{text.text || "(vacío)"}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A text of the scene: what it says, its look, when it shows and where. */
function TextInspector({ editor, scene, text }: TabProps & { text: EditText }) {
  const textId = text.id ?? text.text;
  const sceneId = scene.id ?? String(editor.index);
  const update = (patch: Partial<EditText>, merge?: string) =>
    editor.changeScene(
      (s) => ({
        ...s,
        texts: (s.texts ?? []).map((t) => (t.id === textId ? { ...t, ...patch } : t)),
      }),
      merge,
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-bezel px-2 py-2">
        <button
          type="button"
          className="studio-icon"
          aria-label="Volver a la escena"
          onClick={() => editor.selectText(sceneId, null)}
        >
          <ArrowLeft size={16} />
        </button>
        <p className="studio-heading">
          Texto · escena <span className="timecode">{editor.index + 1}</span>
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
        <Field label="Texto">
          {(fieldId) => (
            <textarea
              id={fieldId}
              rows={2}
              lang="es"
              maxLength={80}
              value={text.text}
              onChange={(e) => update({ text: e.currentTarget.value }, `text-${sceneId}-${textId}`)}
              aria-invalid={text.text.trim() === ""}
              className="studio-field text-sm"
            />
          )}
        </Field>
        <Field label="Estilo">
          {() => (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(STYLES).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={text.style === value}
                  onClick={() => update({ style: value as EditTextStyle })}
                  className="studio-chip"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="Entra (s)"
            value={text.from}
            min={0}
            max={scene.seconds}
            onCommit={(n) => update({ from: Math.max(0, n ?? 0) })}
          />
          <NumberField
            label="Sale (s)"
            value={text.until}
            min={0}
            max={scene.seconds}
            placeholder="al final"
            empty
            onCommit={(n) => update({ until: n })}
          />
        </div>
        <p className="text-xs text-ink-dim">
          Se mueve arrastrando el cuadrado blanco sobre el video, o con estas barras.
        </p>
        <Slider
          label="Izquierda — derecha"
          value={Math.round(text.x * 100)}
          onChange={(v) => update({ x: v / 100 }, `move-${textId}`)}
        />
        <Slider
          label="Arriba — abajo"
          value={Math.round(text.y * 100)}
          onChange={(v) => update({ y: v / 100 }, `move-${textId}`)}
        />
        <button
          type="button"
          className="studio-secondary self-start"
          onClick={editor.removeSelected}
        >
          Borrar este texto
        </button>
      </div>
    </div>
  );
}

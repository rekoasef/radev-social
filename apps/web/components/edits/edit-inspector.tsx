"use client";

import type { EditFormat, EditVoiceSource } from "@radev/core";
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
} from "@radev/video";
import { type ReactNode, useId } from "react";
import type { EditDoubt, EditorAsset } from "@/lib/edit-cut";

// The selected scene's settings (ADR 0037, E4): where it sits in the take, speed, framing, motion,
// sound, narration and its texts. Every change goes through `onChange` with a merge key, so typing
// or dragging a slider is one undo step.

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
const sec = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(".", ",");
const num = (value: string) => {
  const n = Number.parseFloat(value.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export type SceneActions = {
  moveBefore: (() => void) | null;
  moveAfter: (() => void) | null;
  split: () => void;
  duplicate: () => void;
  remove: (() => void) | null;
};

export type InspectorProps = {
  index: number;
  scene: EditPlanScene;
  asset: EditorAsset | undefined;
  format: EditFormat;
  voice: EditVoiceSource;
  doubt: EditDoubt | undefined;
  /** The doubt is from an older version of the plan. */
  doubtVersion: number | null;
  selectedTextId: string | null;
  actions: SceneActions;
  onChange: (next: (scene: EditPlanScene) => EditPlanScene, merge?: string) => void;
  onLength: (seconds: number) => void;
  onStart: (from: number) => void;
  onSpeed: (speed: number) => void;
  onSelectText: (id: string) => void;
  onAddText: () => void;
  /** Copies this scene's color to every scene. */
  onFilterToAll: () => void;
};

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="plate-text text-ink-dim">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export function EditInspector(props: InspectorProps) {
  const { scene, asset, actions, onChange } = props;
  const id = scene.id ?? String(props.index);
  const video = asset?.kind === "video";
  const framing = sceneFraming(props.format, scene, asset?.width ?? 0, asset?.height ?? 0);
  const position = scene.position ?? CENTER;
  const span = sceneSpan(scene);

  return (
    <div className="flex flex-col gap-4 rounded-md border border-bezel bg-panel p-4">
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold text-ink">
          Escena {props.index + 1} · {scene.asset}
        </h3>
        <p className="text-sm text-ink-dim">
          {video
            ? `Usa del ${sec(scene.from)} al ${sec(scene.from + span)} s de la toma (dura ${sec(asset?.seconds ?? 0)} s).`
            : "Una foto."}
        </p>
        {scene.why && <p className="text-sm text-ink-dim">La IA: {scene.why}</p>}
        {props.doubt && (
          <p className="text-sm text-tally-amber">
            Duda del control{props.doubtVersion ? ` (versión ${props.doubtVersion})` : ""}:{" "}
            {props.doubt.problem} (se ve: {props.doubt.seen})
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Action label="← Antes" onClick={actions.moveBefore} />
        <Action label="Después →" onClick={actions.moveAfter} />
        <Action label="Dividir en el cursor" onClick={actions.split} />
        <Action label="Duplicar" onClick={actions.duplicate} />
        <Action label="Borrar" onClick={actions.remove} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Dura (s)">
          {(fieldId) => (
            <input
              id={fieldId}
              key={`len-${id}-${scene.seconds}`}
              type="number"
              step={0.1}
              min={0.5}
              max={30}
              defaultValue={scene.seconds}
              onBlur={(e) => {
                const n = num(e.currentTarget.value);
                if (n !== null && n !== scene.seconds) props.onLength(n);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="console-field"
            />
          )}
        </Field>
        {video && (
          <Field label="Empieza en la toma (s)">
            {(fieldId) => (
              <input
                id={fieldId}
                key={`from-${id}-${scene.from}`}
                type="number"
                step={0.1}
                min={0}
                defaultValue={scene.from}
                onBlur={(e) => {
                  const n = num(e.currentTarget.value);
                  if (n !== null && n !== scene.from) props.onStart(n);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="console-field"
              />
            )}
          </Field>
        )}
        {video && (
          <Field label="Velocidad">
            {(fieldId) => (
              <select
                id={fieldId}
                value={scene.speed ?? 1}
                onChange={(e) => props.onSpeed(Number(e.currentTarget.value))}
                className="console-field"
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {String(s).replace(".", ",")}×
                  </option>
                ))}
              </select>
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
                onChange((s) => ({ ...s, framing: value }));
              }}
              className="console-field"
            >
              <option value="auto">Automático</option>
              <option value="cover">Llenar el cuadro</option>
              <option value="fit">Entera, con fondo</option>
            </select>
          )}
        </Field>
        <Field label="Movimiento">
          {(fieldId) => (
            <select
              id={fieldId}
              value={scene.motion ?? "auto"}
              onChange={(e) => {
                const value = e.currentTarget.value as NonNullable<EditPlanScene["motion"]>;
                onChange((s) => ({ ...s, motion: value }));
              }}
              className="console-field"
            >
              <option value="auto">Suave</option>
              <option value="in">Acercar</option>
              <option value="out">Alejar</option>
              <option value="none">Quieta</option>
            </select>
          )}
        </Field>
      </div>

      {framing === "cover" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="plate-text text-ink-dim">Mover el recorte</legend>
          <Range
            label="Izquierda — derecha"
            value={position.x}
            onChange={(x) => onChange((s) => ({ ...s, position: { ...position, x } }), `pos-${id}`)}
          />
          <Range
            label="Arriba — abajo"
            value={position.y}
            onChange={(y) => onChange((s) => ({ ...s, position: { ...position, y } }), `pos-${id}`)}
          />
        </fieldset>
      )}

      {video && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={scene.keepSound}
            onChange={(e) => {
              const keepSound = e.currentTarget.checked;
              onChange((s) => ({ ...s, keepSound }));
            }}
          />
          Se escucha el sonido de la toma
        </label>
      )}
      {video && scene.keepSound && (
        <Range
          label="Volumen del sonido"
          value={sceneVolume(scene)}
          onChange={(volume) => onChange((s) => ({ ...s, volume }), `vol-${id}`)}
        />
      )}

      <Field label="Cómo entra">
        {(fieldId) =>
          props.index === 0 ? (
            <p id={fieldId} className="text-sm text-ink-dim">
              La primera escena arranca con corte.
            </p>
          ) : (
            <select
              id={fieldId}
              value={sceneTransition(scene, props.index)}
              onChange={(e) => {
                const transition = e.currentTarget.value as EditTransition;
                onChange((s) => ({ ...s, transition }));
              }}
              className="console-field"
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

      <ColorPanel {...props} />

      {props.voice === "elevenlabs" && (
        <Field label="Relato (lo que dice la voz)">
          {(fieldId) => (
            <textarea
              id={fieldId}
              rows={2}
              lang="es"
              maxLength={200}
              value={scene.say}
              onChange={(e) => {
                const say = e.currentTarget.value;
                onChange((s) => ({ ...s, say }), `say-${id}`);
              }}
              className="console-field text-sm"
            />
          )}
        </Field>
      )}

      <TextList {...props} />
    </div>
  );
}

function Action({ label, onClick }: { label: string; onClick: (() => void) | null }) {
  return (
    <button
      type="button"
      className="console-button"
      onClick={onClick ?? undefined}
      disabled={!onClick}
    >
      {label}
    </button>
  );
}

function Range({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 text-sm">
      <label htmlFor={id} className="w-40 shrink-0 text-ink-dim">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.currentTarget.value) / 100)}
        className="w-full"
      />
    </div>
  );
}

/** The scene's color: a preset plus brightness, contrast and saturation. */
function ColorPanel({ scene, index, onChange, onFilterToAll }: InspectorProps) {
  const id = scene.id ?? String(index);
  const filter = scene.filter ?? NO_FILTER;
  const set = (patch: Partial<EditFilter>, merge?: string) =>
    onChange((s) => ({ ...s, filter: { ...(s.filter ?? NO_FILTER), ...patch } }), merge);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="plate-text text-ink-dim">Color</legend>
      <div className="flex flex-wrap gap-2">
        {Object.entries(PRESETS).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter.preset === value}
            onClick={() => set({ preset: value as EditFilterPreset })}
            className="console-button"
          >
            {label}
          </button>
        ))}
      </div>
      <Range
        label="Brillo"
        value={(filter.brightness - 0.5) / 1}
        onChange={(v) => set({ brightness: Math.round((0.5 + v) * 100) / 100 }, `bri-${id}`)}
      />
      <Range
        label="Contraste"
        value={(filter.contrast - 0.5) / 1}
        onChange={(v) => set({ contrast: Math.round((0.5 + v) * 100) / 100 }, `con-${id}`)}
      />
      <Range
        label="Saturación"
        value={filter.saturation / 2}
        onChange={(v) => set({ saturation: Math.round(v * 200) / 100 }, `sat-${id}`)}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="console-button"
          onClick={() => onChange((s) => ({ ...s, filter: undefined }))}
          disabled={!scene.filter}
        >
          Quitar el color
        </button>
        <button type="button" className="console-button" onClick={onFilterToAll}>
          Aplicar a todas las escenas
        </button>
      </div>
    </fieldset>
  );
}

function TextList(props: InspectorProps) {
  const { scene, onChange } = props;
  const texts = scene.texts ?? [];
  const sceneId = scene.id ?? String(props.index);
  const update = (textId: string, patch: Partial<EditText>, merge?: string) =>
    onChange(
      (s) => ({
        ...s,
        texts: (s.texts ?? []).map((t) => (t.id === textId ? { ...t, ...patch } : t)),
      }),
      merge,
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="plate-text text-ink-dim">Textos en pantalla</h4>
        <button
          type="button"
          className="console-button"
          onClick={props.onAddText}
          disabled={texts.length >= 8}
        >
          + Texto
        </button>
      </div>
      {texts.length === 0 && <p className="text-sm text-ink-dim">Esta escena no tiene textos.</p>}
      {texts.map((text, k) => {
        const textId = text.id ?? String(k);
        const open = textId === props.selectedTextId;
        if (!open) {
          return (
            <button
              key={textId}
              type="button"
              onClick={() => props.onSelectText(textId)}
              className="rounded-sm border border-bezel px-3 py-2 text-left text-sm text-ink hover:border-ink-faint"
            >
              <span className="text-ink-dim">{STYLES[text.style]}:</span> {text.text}
            </button>
          );
        }
        return (
          <div
            key={textId}
            className="flex flex-col gap-3 rounded-sm border border-ink-faint bg-panel-raised p-3"
          >
            <Field label="Texto">
              {(fieldId) => (
                <input
                  id={fieldId}
                  type="text"
                  lang="es"
                  maxLength={80}
                  value={text.text}
                  onChange={(e) =>
                    update(textId, { text: e.currentTarget.value }, `text-${sceneId}-${textId}`)
                  }
                  aria-invalid={text.text.trim() === ""}
                  className="console-field"
                />
              )}
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Estilo">
                {(fieldId) => (
                  <select
                    id={fieldId}
                    value={text.style}
                    onChange={(e) =>
                      update(textId, { style: e.currentTarget.value as EditTextStyle })
                    }
                    className="console-field"
                  >
                    {Object.entries(STYLES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Entra (s)">
                {(fieldId) => (
                  <input
                    id={fieldId}
                    key={`from-${textId}-${text.from}`}
                    type="number"
                    step={0.1}
                    min={0}
                    max={scene.seconds}
                    defaultValue={text.from}
                    onBlur={(e) => {
                      const n = num(e.currentTarget.value);
                      if (n !== null) update(textId, { from: Math.max(0, n) });
                    }}
                    className="console-field"
                  />
                )}
              </Field>
              <Field label="Sale (s)">
                {(fieldId) => (
                  <input
                    id={fieldId}
                    key={`until-${textId}-${text.until}`}
                    type="number"
                    step={0.1}
                    min={0}
                    max={scene.seconds}
                    placeholder="al final"
                    defaultValue={text.until ?? ""}
                    onBlur={(e) => {
                      const value = e.currentTarget.value.trim();
                      update(textId, { until: value === "" ? null : num(value) });
                    }}
                    className="console-field"
                  />
                )}
              </Field>
            </div>
            <p className="text-xs text-ink-dim">
              Para moverlo, arrastrá el cuadrado blanco sobre el video o usá estas barras.
            </p>
            <Range
              label="Izquierda — derecha"
              value={text.x}
              onChange={(x) => update(textId, { x }, `move-${textId}`)}
            />
            <Range
              label="Arriba — abajo"
              value={text.y}
              onChange={(y) => update(textId, { y }, `move-${textId}`)}
            />
            <button
              type="button"
              className="console-button self-start"
              onClick={() =>
                onChange((s) => ({ ...s, texts: (s.texts ?? []).filter((t) => t.id !== textId) }))
              }
            >
              Borrar este texto
            </button>
          </div>
        );
      })}
    </div>
  );
}

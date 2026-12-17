"use client";

import {
  COLOR_LOOKS,
  type ColorLook,
  type ColorSettings,
  colorLookOf,
  isNaturalColor,
  NATURAL_COLOR,
} from "@radev/video";
import { PanelSection, Slider } from "./edit-panels";
import type { Editor } from "./editor-model";

const CONTROLS: { key: keyof ColorSettings; label: string; hint: string }[] = [
  { key: "temperature", label: "Temperatura", hint: "Más frío ← → más cálido" },
  { key: "saturation", label: "Intensidad", hint: "Más apagado ← → más vivo" },
  { key: "contrast", label: "Contraste", hint: "Más suave ← → más marcado" },
  { key: "brightness", label: "Brillo", hint: "Más oscuro ← → más claro" },
];

/** K2: one color on its own, and the whites. */
const BY_COLOR: { key: keyof ColorSettings; label: string; hint: string }[] = [
  { key: "greens", label: "Verdes", hint: "El pasto, las plantas: más apagados ← → más intensos" },
  { key: "blues", label: "Azules", hint: "El cielo, el agua" },
  {
    key: "reds",
    label: "Rojos y naranjas",
    hint: "La piel, la madera: con cuidado, cambia las caras",
  },
  {
    key: "whites",
    label: "Blancos",
    hint: "Más cálidos (crema) ← → más blancos y limpios. Cambia todos los blancos: dientes, remeras, paredes",
  },
];

/**
 * The footage's color (K1): a ready look to start from, then each control. It changes on the
 * player at once, as it will be rendered. «Ver sin color» shows the footage as it was filmed.
 */
export function ColorControls({
  color,
  onChange,
  comparing,
  onCompare,
}: {
  color: ColorSettings | undefined;
  /** `merge`: a key so a slider's drag is one step of undo. */
  onChange: (next: ColorSettings, merge?: string) => void;
  comparing: boolean;
  onCompare: (comparing: boolean) => void;
}) {
  const current = color ?? NATURAL_COLOR;
  const look = colorLookOf(current);
  const natural = isNaturalColor(current);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estilos listos">
        {(Object.keys(COLOR_LOOKS) as ColorLook[]).map((key) => (
          <button
            key={key}
            type="button"
            className={look === key ? "studio-primary h-8" : "studio-secondary h-8"}
            aria-pressed={look === key}
            onClick={() => onChange(COLOR_LOOKS[key].color)}
          >
            {COLOR_LOOKS[key].label}
          </button>
        ))}
      </div>
      {look === null && <p className="text-xs text-ink-faint">A tu gusto (lo moviste a mano).</p>}
      {CONTROLS.map(({ key, label, hint }) => (
        <ColorSlider
          key={key}
          label={label}
          hint={hint}
          value={current[key]}
          onChange={(v) => onChange({ ...current, [key]: v }, `color-${key}`)}
        />
      ))}
      <span className="studio-label mt-1">Por color</span>
      {BY_COLOR.map(({ key, label, hint }) => (
        <ColorSlider
          key={key}
          label={label}
          hint={hint}
          value={current[key]}
          onChange={(v) => onChange({ ...current, [key]: v }, `color-${key}`)}
        />
      ))}
      {!natural && (
        <button
          type="button"
          className={
            comparing ? "studio-primary h-8 self-start" : "studio-secondary h-8 self-start"
          }
          aria-pressed={comparing}
          onClick={() => onCompare(!comparing)}
        >
          {comparing ? "Volver al color" : "Ver sin color"}
        </button>
      )}
      <p className="text-xs text-ink-faint">
        Cambia solo tu material (la grabación, las tomas y las fotos): los textos, los gráficos y el
        logo quedan con los colores de la marca. Se ve igual en el video final.
      </p>
    </div>
  );
}

function ColorSlider({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <Slider label={label} value={value} min={-100} max={100} suffix="" onChange={onChange} />
      <span className="text-[11px] text-ink-faint">{hint}</span>
    </div>
  );
}

/** The «Color» tool of the takes editor. */
export function ColorPanel({ editor }: { editor: Editor }) {
  return (
    <PanelSection title="Color">
      <ColorControls
        color={editor.plan.color}
        onChange={(color, merge) => {
          editor.setColorOff(false);
          editor.apply((p) => ({ ...p, color }), merge);
        }}
        comparing={editor.colorOff}
        onCompare={editor.setColorOff}
      />
    </PanelSection>
  );
}

"use client";

import {
  COLOR_LOOKS,
  type ColorLook,
  type ColorSettings,
  colorLookOf,
  isNaturalColor,
  NATURAL_COLOR,
} from "@radev/video";
import { useState, useTransition } from "react";
import { saveBrandColorAction } from "@/app/(panel)/(studio)/edits/actions";
import { PanelSection, Slider } from "./edit-panels";
import type { Editor } from "./editor-model";

/** The brand of an edit, with the color its new edits start with (null: as filmed). */
export type BrandColor = { name: string; color: ColorSettings | null };

const sameColor = (a: ColorSettings | null, b: ColorSettings | null) =>
  (Object.keys(NATURAL_COLOR) as (keyof ColorSettings)[]).every(
    (k) => (a ?? NATURAL_COLOR)[k] === (b ?? NATURAL_COLOR)[k],
  );

const describeColor = (color: ColorSettings | null) => {
  const look = colorLookOf(color);
  return look === "natural" ? "como se filmó" : look ? COLOR_LOOKS[look].label : "a tu gusto";
};

/**
 * The brand's color (K3): what its new edits start with. This edit's color can become it, or this
 * edit can take it.
 */
function BrandColorRow({
  editId,
  brand,
  current,
  onUse,
}: {
  editId: string;
  brand: BrandColor;
  current: ColorSettings;
  onUse: (color: ColorSettings) => void;
}) {
  // What was saved here, until the page brings the brand again.
  const [saved, setSaved] = useState(brand.color);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const differs = !sameColor(current, saved);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-bezel px-3 py-2">
      <p className="text-xs text-ink-dim">
        Las ediciones nuevas de {brand.name} arrancan con:{" "}
        <span className="text-ink">{describeColor(saved)}</span>
      </p>
      {differs && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="studio-secondary h-7 text-xs"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await saveBrandColorAction({ editId, color: current });
                if (result.ok) {
                  setSaved(current);
                  setMessage(`Guardado: las próximas ediciones de ${brand.name} arrancan así.`);
                } else {
                  setMessage(result.message);
                }
              })
            }
          >
            {pending ? "Guardando…" : `Guardar como el de ${brand.name}`}
          </button>
          {saved && (
            <button
              type="button"
              className="studio-secondary h-7 text-xs"
              onClick={() => onUse(saved)}
            >
              Usar el de {brand.name}
            </button>
          )}
        </div>
      )}
      {message && <p className="text-xs text-ink-dim">{message}</p>}
    </div>
  );
}

const CONTROLS: { key: keyof ColorSettings; label: string; hint: string }[] = [
  { key: "light", label: "Luz", hint: "Menos luz ← → más luz, sin lavar los negros" },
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
  editId,
  brand,
}: {
  color: ColorSettings | undefined;
  /** `merge`: a key so a slider's drag is one step of undo. */
  onChange: (next: ColorSettings, merge?: string) => void;
  comparing: boolean;
  onCompare: (comparing: boolean) => void;
  editId: string;
  /** The edit's brand and the color its new edits start with (K3); null: an edit without brand. */
  brand: BrandColor | null;
}) {
  const current = color ?? NATURAL_COLOR;
  const look = colorLookOf(current);
  const natural = isNaturalColor(current);
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-1.5" aria-label="Estilos listos">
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
      </fieldset>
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
      {brand && <BrandColorRow editId={editId} brand={brand} current={current} onUse={onChange} />}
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
        editId={editor.editId}
        brand={editor.brandColor}
      />
    </PanelSection>
  );
}

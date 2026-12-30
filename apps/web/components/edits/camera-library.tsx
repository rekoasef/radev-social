"use client";

import {
  CAMERA_EFFECT_LABELS,
  type CameraEffectKind,
  cameraEffectKindSchema,
  isTransition,
} from "@radev/video";
import type { ReactNode } from "react";
import type { CameraCutView } from "@/lib/camera-cut";
import type { Picked } from "./camera-timeline";
import { PanelSection } from "./edit-panels";

// What the tabs of the on-camera editor offer to add (ADR 0053, step 5). Everything lands where the
// playhead is, on a word, and stays picked to be adjusted on the right.

/** What a take carries while it is dragged to the timeline. */
export const MOMENT_DRAG = "application/x-radev-moment";

export type TextPreset = "label" | "big" | "sign" | "step";

const TEXTS: { id: TextPreset; name: string; title: string; look: ReactNode }[] = [
  {
    id: "big",
    name: "Palabra gigante",
    title: "Enorme, detrás de la persona",
    look: <span className="text-2xl leading-none font-black uppercase">Wow</span>,
  },
  {
    id: "label",
    name: "Texto libre",
    title: "Donde quieras en el cuadro",
    look: <span className="text-sm font-semibold">Tu texto</span>,
  },
  {
    id: "sign",
    name: "Cartel",
    title: "Para enumerar: 1, 2, 3",
    look: (
      <span className="rounded-sm bg-tally-amber px-2 py-0.5 text-xs font-bold text-black">
        1. Idea
      </span>
    ),
  },
  {
    id: "step",
    name: "Paso",
    title: "Una lista que se tilda",
    look: <span className="text-xs font-semibold">✓ Listo</span>,
  },
];

function Card({
  name,
  title,
  look,
  label,
  onClick,
}: {
  name: string;
  /** What it does, on hover. */
  title: string;
  look?: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      onClick={onClick}
      className="flex flex-col overflow-hidden rounded-md border border-bezel bg-console text-left hover:border-ink-faint focus-visible:outline-2 focus-visible:outline-tally-amber"
    >
      {look && (
        <span aria-hidden className="flex h-14 items-center justify-center bg-panel-raised">
          {look}
        </span>
      )}
      <span className="truncate px-2 py-1.5 text-xs text-ink">{name}</span>
    </button>
  );
}

const Grid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 gap-2">{children}</div>
);

export function TextLibrary({ onAdd }: { onAdd: (preset: TextPreset) => void }) {
  return (
    <Grid>
      {TEXTS.map((t) => (
        <Card key={t.id} {...t} label={`Agregar: ${t.name}`} onClick={() => onAdd(t.id)} />
      ))}
    </Grid>
  );
}

export function EffectLibrary({ onAdd }: { onAdd: (kind: CameraEffectKind) => void }) {
  const kinds = cameraEffectKindSchema.options;
  const cards = (some: CameraEffectKind[]) => (
    <Grid>
      {some.map((kind) => {
        const { name, hint } = CAMERA_EFFECT_LABELS[kind];
        return (
          <Card
            key={kind}
            name={name}
            title={hint}
            label={`Agregar: ${name}`}
            onClick={() => onAdd(kind)}
          />
        );
      })}
    </Grid>
  );
  return (
    <>
      <PanelSection title="Transiciones">{cards(kinds.filter(isTransition))}</PanelSection>
      <PanelSection title="Golpes">{cards(kinds.filter((k) => !isTransition(k)))}</PanelSection>
    </>
  );
}

const ZOOMS = [
  { zoom: 1, name: "Abierto", title: "Como se grabó" },
  { zoom: 1.15, name: "Un poco", title: "Apenas más cerca" },
  { zoom: 1.3, name: "Cerca", title: "Para una idea importante" },
  { zoom: 1.6, name: "Muy cerca", title: "Para el remate" },
] as const;

export function CameraLibrary({ onAdd }: { onAdd: (zoom: number) => void }) {
  return (
    <Grid>
      {ZOOMS.map(({ zoom, name, title }) => (
        <Card
          key={zoom}
          name={name}
          title={title}
          label={`Agregar: cámara ${name.toLowerCase()}`}
          look={
            <span className="relative flex size-10 items-end justify-center overflow-hidden rounded-sm border border-bezel-strong">
              <span
                className="block size-5 rounded-t-full bg-ink-dim"
                style={{ transform: `scale(${zoom * zoom})`, transformOrigin: "50% 100%" }}
              />
            </span>
          }
          onClick={() => onAdd(zoom)}
        />
      ))}
    </Grid>
  );
}

/** The takes: a click puts one where the playhead is; dragged, where it is dropped. */
export function MomentLibrary({
  moments,
  onAdd,
}: {
  moments: CameraCutView["moments"];
  onAdd: (moment: string) => void;
}) {
  if (moments.length === 0) {
    return (
      <p className="text-sm text-ink-dim">
        Esta edición tiene solo la grabación. Sumá tomas o fotos para ponerlas encima mientras
        hablás.
      </p>
    );
  }
  return (
    <>
      <p className="text-xs text-ink-dim">
        Arrastrá una a la línea de tiempo, o tocala para ponerla en el cursor.
      </p>
      <Grid>
        {moments.map((moment) => (
          <button
            key={moment.id}
            type="button"
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(MOMENT_DRAG, moment.id);
              event.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => onAdd(moment.id)}
            aria-label={`Poner la toma ${moment.ref}: ${moment.shows}`}
            className="flex cursor-grab flex-col gap-1 rounded-md border border-bezel bg-console p-1.5 text-left text-xs hover:border-ink-faint active:cursor-grabbing"
          >
            {moment.thumb && (
              // biome-ignore lint/performance/noImgElement: a kept frame of the edit, served by the panel
              <img
                src={moment.thumb}
                alt=""
                loading="lazy"
                draggable={false}
                className="aspect-video w-full rounded-sm bg-panel object-cover"
              />
            )}
            <span className="timecode text-tally-green">{moment.ref}</span>
            <span className="line-clamp-2 text-ink">{moment.shows}</span>
          </button>
        ))}
      </Grid>
    </>
  );
}

export type Row = {
  item: NonNullable<Picked>;
  second: number;
  text: string;
  problem?: string | null;
};

/** What is already in the video, in order: a click picks it and goes there. */
export function Placed({
  rows,
  picked,
  onPick,
}: {
  rows: readonly Row[];
  picked: Picked;
  onPick: (item: NonNullable<Picked>) => void;
}) {
  if (rows.length === 0) return null;
  const at = (item: Picked) => (item && item.kind !== "hook" ? item.at : null);
  return (
    <PanelSection title="En el video">
      <ul className="-mx-2 flex flex-col">
        {[...rows]
          .sort((a, b) => a.second - b.second)
          .map((row) => (
            <li key={`${row.item.kind}-${at(row.item)}`}>
              <button
                type="button"
                aria-pressed={picked?.kind === row.item.kind && at(picked) === at(row.item)}
                onClick={() => onPick(row.item)}
                className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-panel-raised aria-pressed:bg-bezel"
              >
                <span className="timecode text-xs leading-5 text-ink-faint">
                  {row.second.toFixed(1).replace(".", ",")}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-ink">{row.text}</span>
                  {row.problem && (
                    <span className="text-xs text-tally-amber">No se ve: {row.problem}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
      </ul>
    </PanelSection>
  );
}

"use client";

import {
  CAMERA_BIG_MAX,
  CAMERA_SIGN_MAX,
  CAMERA_TEXT_MAX,
  type CameraCatalog,
  type CameraPlanDoc,
  DEMO_LABELS,
  removeCameraEffect,
  removeCameraLabel,
  removeCameraMove,
  removeItem,
  setBigText,
  setCameraEffect,
  setCameraLabel,
  setCameraMove,
  setCameraText,
  setCoverSplit,
  setGraphic,
  setGraphicText,
  setSignText,
  type TimelineItem,
} from "@radev/video";
import type { PointerEvent } from "react";
import { useRef } from "react";
import type { CameraCutView } from "@/lib/camera-cut";
import { CameraEffects } from "./camera-effects";
import { CameraGraphics } from "./camera-graphics";
import { CameraLabels } from "./camera-labels";
import { CameraMoves } from "./camera-moves";
import { SceneEditor } from "./camera-panel";
import type { Picked } from "./camera-timeline";
import { PanelSection, Toggle } from "./edit-panels";

type Change = (next: (plan: CameraPlanDoc) => CameraPlanDoc, merge?: string) => void;

/** Whether what is picked is still in the cut (undoing can take it away). */
export function pickedIn(plan: CameraPlanDoc, picked: Picked): boolean {
  if (!picked) return false;
  if (picked.kind === "hook") return plan.hook !== null;
  const list: readonly { at: number }[] | undefined = {
    big: plan.big,
    sign: plan.signs,
    label: plan.labels,
    graphic: plan.graphics,
    camera: plan.camera,
    effect: plan.effects,
    scene: plan.panel?.scenes,
    demo: plan.demos,
    cover: plan.covers.map((c) => ({ at: c.first })),
  }[picked.kind];
  return list?.some((i) => i.at === picked.at) ?? false;
}

/** Everything that can be changed of the block picked on the timeline. */
export function PickedPanel({
  plan,
  view,
  catalog,
  picked,
  placeOf,
  unseen,
  onGo,
  onChange,
  onRemove,
}: {
  plan: CameraPlanDoc;
  view: CameraCutView;
  catalog: CameraCatalog;
  picked: NonNullable<Picked>;
  placeOf: (id: number) => { word: string; second: number } | null;
  /** Why the effect on a word is not drawn. */
  unseen: (at: number) => string | null;
  onGo: (at: number) => void;
  onChange: Change;
  onRemove: () => void;
}) {
  const words = view.phrases.flatMap((p) => p.words);
  if (picked.kind === "scene") {
    const scene = plan.panel?.scenes.find((s) => s.at === picked.at);
    return scene ? (
      <SceneEditor
        scene={scene}
        words={words.filter((w) => w.kept)}
        moments={view.moments}
        catalog={catalog}
        onChange={onChange}
        onRemove={onRemove}
      />
    ) : null;
  }
  if (picked.kind === "demo") {
    const demo = plan.demos?.find((d) => d.at === picked.at);
    if (!demo) return null;
    return (
      <PanelSection title={DEMO_LABELS[demo.kind].name}>
        <p className="text-sm text-ink">{DEMO_LABELS[demo.kind].hint}.</p>
        <p className="text-xs text-ink-dim">
          Arrastralo o estiralo en la línea de tiempo para que caiga justo cuando lo decís.
        </p>
        <button type="button" className="studio-secondary w-fit" onClick={onRemove}>
          Sacar
        </button>
      </PanelSection>
    );
  }
  if (picked.kind === "camera") {
    return (
      <PanelSection title="Cámara">
        <CameraMoves
          moves={(plan.camera ?? []).filter((m) => m.at === picked.at)}
          placeOf={placeOf}
          onGo={onGo}
          onChange={(at, next) => onChange((p) => setCameraMove(p, at, next), `camera-${at}`)}
          onRemove={(at) => onChange((p) => removeCameraMove(p, at))}
        />
      </PanelSection>
    );
  }
  if (picked.kind === "effect") {
    return (
      <PanelSection title="Efecto">
        <CameraEffects
          effects={(plan.effects ?? []).filter((e) => e.at === picked.at)}
          placeOf={placeOf}
          unseen={() => unseen(picked.at)}
          onGo={onGo}
          onChange={(at, kind) => onChange((p) => setCameraEffect(p, at, kind))}
          onRemove={(at) => onChange((p) => removeCameraEffect(p, at))}
        />
      </PanelSection>
    );
  }
  if (picked.kind === "label") {
    return (
      <PanelSection title="Texto libre">
        <CameraLabels
          labels={(plan.labels ?? []).filter((l) => l.at === picked.at)}
          words={words.filter((w) => w.kept)}
          onGo={onGo}
          onChange={(at, next) => onChange((p) => setCameraLabel(p, at, next), `label-${at}`)}
          onRemove={(at) => onChange((p) => removeCameraLabel(p, at))}
        />
        <p className="text-xs text-ink-faint">También lo podés arrastrar sobre el video.</p>
      </PanelSection>
    );
  }
  if (picked.kind === "graphic") {
    return (
      <PanelSection title="Gráfico">
        <CameraGraphics
          graphics={(plan.graphics ?? []).filter((g) => g.at === picked.at)}
          seen={new Set(view.player.graphics?.map((g) => g.at))}
          words={words}
          onGo={onGo}
          onChange={(at, next) => onChange((p) => setGraphic(p, at, next), `graphic-${at}`)}
          onText={(at, i, text) =>
            onChange((p) => setGraphicText(p, at, i, text), `graphic-${at}-${i}`)
          }
          onRemove={(at) => onChange((p) => removeItem(p, { kind: "graphic", at }))}
        />
        <p className="text-xs text-ink-faint">También lo podés arrastrar sobre el video.</p>
      </PanelSection>
    );
  }
  if (picked.kind === "cover") {
    const cover = view.covers.find((c) => c.first === picked.at);
    if (!cover) return null;
    const thumb = view.moments.find((m) => m.ref === cover.ref && m.thumb)?.thumb;
    return (
      <PanelSection
        title="Toma"
        aside={<span className="timecode text-xs text-tally-green">{cover.ref}</span>}
      >
        {thumb && (
          // biome-ignore lint/performance/noImgElement: a kept frame of the edit, served by the panel
          <img src={thumb} alt="" className="aspect-video w-full rounded-sm object-cover" />
        )}
        <p className="text-sm text-ink">{cover.shows}</p>
        {!cover.marked && view.player.people.some((p) => p.face) && (
          <Toggle
            checked={cover.split}
            onChange={(split) => onChange((p) => setCoverSplit(p, cover.first, split))}
          >
            Pantalla partida: la toma en una parte y vos en la otra
          </Toggle>
        )}
        <button type="button" className="studio-secondary w-fit" onClick={onRemove}>
          Sacar la toma
        </button>
      </PanelSection>
    );
  }
  const { title, value, max, hint, set } = textOf(plan, picked);
  if (value == null) return null;
  return (
    <PanelSection title={title}>
      <textarea
        aria-label="Qué dice el texto elegido"
        value={value}
        maxLength={max}
        rows={2}
        lang="es"
        onChange={(e) => {
          // One line: it is broken by the video, not here.
          const text = e.currentTarget.value.replace(/\s*\n\s*/g, " ");
          onChange((p) => set(p, text), `text-${picked.kind}`);
        }}
        className="studio-field text-sm"
      />
      <p className="text-xs text-ink-dim">{hint}</p>
      <button type="button" className="studio-secondary w-fit" onClick={onRemove}>
        Sacar
      </button>
    </PanelSection>
  );
}

/** What a picked text says, how long it can be and how it is changed. */
function textOf(plan: CameraPlanDoc, picked: TimelineItem) {
  if (picked.kind === "hook") {
    return {
      title: "Texto del comienzo",
      value: plan.hook,
      max: CAMERA_TEXT_MAX,
      hint: "Se ve desde el primer instante. Estiralo en la línea de tiempo para que dure más.",
      set: (p: CameraPlanDoc, text: string) => setCameraText(p, "hook", text),
    };
  }
  const { at } = picked;
  if (picked.kind === "sign") {
    return {
      title: "Cartel",
      value: plan.signs?.find((s) => s.at === at)?.text,
      max: CAMERA_SIGN_MAX,
      hint: "Entra en su palabra. Arrastralo en la línea de tiempo para cambiarla.",
      set: (p: CameraPlanDoc, text: string) => setSignText(p, at, text),
    };
  }
  return {
    title: "Palabra gigante",
    value: plan.big?.find((b) => b.at === at)?.text,
    max: CAMERA_BIG_MAX,
    hint: "Acá se ve delante tuyo; en el video exportado va detrás, si se lee.",
    set: (p: CameraPlanDoc, text: string) => setBigText(p, at, text),
  };
}

const STEP = 0.01;

/**
 * The box over the picked text or graphic on the video: dragged, it takes it along. It is where the
 * thing is drawn, which can be off what was asked: the video moves a text away from the face.
 */
export function PlaceHandle({
  view,
  picked,
  onChange,
}: {
  view: CameraCutView;
  picked: Picked;
  onChange: Change;
}) {
  /** From the pointer to the middle of the thing, in parts of the frame. */
  const grab = useRef<{ x: number; y: number } | null>(null);
  if (picked?.kind !== "label" && picked?.kind !== "graphic") return null;
  const { kind, at } = picked;
  const drawn = (kind === "label" ? view.player.labels : view.player.graphics)?.find(
    (i) => i.at === at,
  );
  if (!drawn) return null;
  const place = (x: number, y: number) => {
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
    const to = { x: clamp(x), y: clamp(y) };
    onChange(
      (p) => (kind === "label" ? setCameraLabel(p, at, to) : setGraphic(p, at, to)),
      `place-${kind}-${at}`,
    );
  };
  const pointer = (event: PointerEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.parentElement?.getBoundingClientRect();
    return box
      ? { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
      : null;
  };
  const stop = () => {
    grab.current = null;
  };
  return (
    <button
      type="button"
      aria-label={
        kind === "label" ? "Mover el texto sobre el video" : "Mover el gráfico sobre el video"
      }
      className="pointer-events-auto absolute h-10 w-[45%] -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-sm border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
      style={{ left: `${drawn.x * 100}%`, top: `${drawn.y * 100}%` }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
        const on = pointer(event);
        grab.current = on && { x: drawn.x - on.x, y: drawn.y - on.y };
      }}
      onPointerMove={(event) => {
        const on = pointer(event);
        if (on && grab.current) place(on.x + grab.current.x, on.y + grab.current.y);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        const by = {
          ArrowLeft: [-STEP, 0],
          ArrowRight: [STEP, 0],
          ArrowUp: [0, -STEP],
          ArrowDown: [0, STEP],
        }[event.key];
        if (!by) return;
        event.preventDefault();
        place(drawn.x + (by[0] ?? 0), drawn.y + (by[1] ?? 0));
      }}
    />
  );
}

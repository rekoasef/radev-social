"use client";

import { EDIT_FPS, type EditPlanScene, editSceneStarts, nearestFrame } from "@radev/video";
import type { PlayerRef } from "@remotion/player";
import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { EditDoubt, EditorAsset } from "@/lib/edit-cut";

// The timeline (ADR 0037, E4): one block per scene, as wide as it lasts. A click selects it and
// jumps there (to jump anywhere, the player's own bar); dragging a block reorders; its edges trim (the start moves the span inside the take,
// the end lengthens or shortens it). Below, a row with the texts. The playhead follows the player.

type Trim = { index: number; edge: "start" | "end"; x: number; perSecond: number; key: string };

export type TimelineProps = {
  scenes: readonly EditPlanScene[];
  assets: Record<string, EditorAsset>;
  doubts: Record<string, EditDoubt>;
  selectedId: string | null;
  selectedTextId: string | null;
  playerRef: RefObject<PlayerRef | null>;
  onSelectScene: (id: string, frame: number) => void;
  onSelectText: (sceneId: string, textId: string, frame: number) => void;
  onMove: (from: number, to: number) => void;
  /** `delta`: seconds of the video since the drag started; `key` is the same for the whole drag. */
  onTrim: (index: number, edge: "start" | "end", delta: number, key: string) => void;
};

export const clock = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = (seconds - m * 60).toFixed(1).replace(".", ",");
  return `${m}:${s.padStart(4, "0")}`;
};

export function EditTimeline(props: TimelineProps) {
  const { scenes, assets, doubts, selectedId, selectedTextId, playerRef } = props;
  const track = useRef<HTMLDivElement>(null);
  const trim = useRef<Trim | null>(null);
  const [frame, setFrame] = useState(0);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const starts = editSceneStarts({ scenes });
  const total = scenes.reduce((sum, s) => sum + s.seconds, 0);
  const totalFrames = Math.max(1, Math.round(total * EDIT_FPS));
  const pct = (seconds: number) => `${(seconds / total) * 100}%`;

  // The playhead follows the player, playing or jumping.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const update = (event: { detail: { frame: number } }) => setFrame(event.detail.frame);
    player.addEventListener("frameupdate", update);
    player.addEventListener("seeked", update);
    return () => {
      player.removeEventListener("frameupdate", update);
      player.removeEventListener("seeked", update);
    };
  }, [playerRef]);

  const startTrim = (event: PointerEvent, index: number, edge: "start" | "end") => {
    event.stopPropagation();
    event.preventDefault();
    const width = track.current?.getBoundingClientRect().width ?? 1;
    event.currentTarget.setPointerCapture(event.pointerId);
    trim.current = {
      index,
      edge,
      x: event.clientX,
      perSecond: width / total,
      key: `trim-${index}-${edge}-${event.timeStamp}`,
    };
  };
  const moveTrim = (event: PointerEvent) => {
    const t = trim.current;
    if (!t) return;
    props.onTrim(t.index, t.edge, (event.clientX - t.x) / t.perSecond, t.key);
  };
  const endTrim = () => {
    trim.current = null;
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-ink-dim">
        <span className="plate-text">Línea de tiempo</span>
        <span className="tabular-nums">
          {clock(frame / EDIT_FPS)} / {clock(total)}
        </span>
      </div>

      <div className="relative select-none">
        <div
          ref={track}
          className="flex h-20 gap-px overflow-hidden rounded-md border border-bezel bg-console"
        >
          {scenes.map((scene, index) => {
            const id = scene.id ?? String(index);
            const asset = assets[scene.asset];
            const thumb = nearestFrame(asset?.frames ?? [], scene.from + 0.5);
            const selected = id === selectedId;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: a drop target while dragging a scene; the keyboard way is «← Antes» and «Después →»
              <div
                key={id}
                className={`group relative h-full min-w-0 shrink-0 ${over === index && dragging !== index ? "outline-2 outline-tally-blue" : ""} ${dragging === index ? "opacity-50" : ""}`}
                style={{ width: pct(scene.seconds) }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(index);
                }}
                onDragLeave={() => setOver((o) => (o === index ? null : o))}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragging !== null && dragging !== index) props.onMove(dragging, index);
                  setDragging(null);
                  setOver(null);
                }}
              >
                <button
                  type="button"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    setDragging(index);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  onClick={() => props.onSelectScene(id, starts[index] ?? 0)}
                  aria-pressed={selected}
                  aria-label={`Escena ${index + 1}, ${scene.asset}, ${scene.seconds.toFixed(1).replace(".", ",")} s`}
                  className={`h-full w-full cursor-grab overflow-hidden bg-cover bg-center text-left active:cursor-grabbing ${selected ? "ring-2 ring-ink ring-inset" : ""}`}
                  style={thumb ? { backgroundImage: `url(${thumb.url})` } : undefined}
                >
                  <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-0.5 text-[11px] text-ink">
                    {index + 1} · {scene.asset}
                    {(scene.speed ?? 1) !== 1 ? ` · ${scene.speed}×` : ""}
                  </span>
                  {doubts[id] ? (
                    <span
                      className="absolute top-1 left-1 size-2.5 rounded-full bg-tally-amber"
                      title="El control tiene una duda"
                    />
                  ) : null}
                </button>
                {(["start", "end"] as const).map((edge) => (
                  <span
                    key={edge}
                    role="slider"
                    tabIndex={-1}
                    aria-label={edge === "start" ? "Recortar el comienzo" : "Recortar el final"}
                    aria-valuenow={edge === "start" ? scene.from : scene.seconds}
                    className={`absolute inset-y-0 z-10 w-2 cursor-ew-resize bg-ink/0 transition-colors hover:bg-ink/70 group-hover:bg-ink/30 ${edge === "start" ? "left-0" : "right-0"}`}
                    onPointerDown={(event) => startTrim(event, index, edge)}
                    onPointerMove={moveTrim}
                    onPointerUp={endTrim}
                    onPointerCancel={endTrim}
                  />
                ))}
              </div>
            );
          })}
        </div>

        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-tally-red"
          style={{ left: `${(Math.min(frame, totalFrames) / totalFrames) * 100}%` }}
        />
      </div>

      <div className="relative h-7 rounded-md border border-bezel bg-console">
        {scenes.flatMap((scene, index) =>
          (scene.texts ?? []).map((text) => {
            const start = (starts[index] ?? 0) / EDIT_FPS;
            const end = Math.min(scene.seconds, text.until ?? scene.seconds);
            const from = Math.min(text.from, scene.seconds);
            const id = text.id ?? text.text;
            return (
              <button
                key={`${scene.id}-${id}`}
                type="button"
                onClick={() =>
                  props.onSelectText(
                    scene.id ?? String(index),
                    id,
                    Math.round((start + from) * EDIT_FPS) + 6,
                  )
                }
                aria-pressed={id === selectedTextId}
                className={`absolute inset-y-0.5 truncate rounded-sm px-1 text-left text-[11px] ${id === selectedTextId ? "bg-ink text-console" : "bg-tally-blue/30 text-ink hover:bg-tally-blue/50"}`}
                style={{
                  left: pct(start + from),
                  width: `max(${pct(Math.max(0.2, end - from))}, 6px)`,
                }}
              >
                {text.text}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}

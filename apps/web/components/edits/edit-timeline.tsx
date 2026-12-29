"use client";

import {
  EDIT_FPS,
  type EditPlan,
  type EditPlanScene,
  editVoiceTrack,
  MAX_SCENES,
} from "@radev/video";
import { Copy, Scissors, Trash } from "lucide-react";
import { type DragEvent, type PointerEvent, useMemo, useRef, useState } from "react";
import { ASSET_DRAG } from "./edit-panels";
import type { Editor } from "./editor-model";
import { Filmstrip, TimelineFrame, TrackLabel, wordsFit } from "./timeline-frame";
import { useWaveform, Waveform } from "./waveform";

// The timeline (ADR 0037, like CapCut): the whole width under the player, in tracks. Texts on top,
// the video (one block per scene, as long as it lasts, with its takes as a strip of thumbnails), the
// voice (each part with its words) and the music (its wave, repeated as it loops). A ruler to jump
// and drag the playhead; zoom with the buttons or Ctrl+wheel. A scene is dragged to reorder and its
// edges trim; a take or photo dragged from «Material» comes in as a new scene where it is dropped.

const ROWS = { texts: 28, video: 60, voice: 40, music: 34 } as const;
type Trim = { index: number; edge: "start" | "end"; x: number; key: string };

const url = (base: string, path: string) => (path.startsWith("/") ? path : `${base}${path}`);

export function EditTimeline({ editor }: { editor: Editor }) {
  const { plan, cut, starts, total } = editor;
  const texts = useMemo(() => layoutTexts(plan, starts), [plan, starts]);

  const canSplit = (now: number) => {
    const s = editor.scene;
    if (!s) return false;
    const start = (starts[editor.index] ?? 0) / EDIT_FPS;
    return now > start + 0.5 && now < start + s.seconds - 0.5;
  };

  return (
    <TimelineFrame
      playerRef={editor.playerRef}
      total={total}
      onSeek={editor.seek}
      tools={(now) => (
        <>
          <button
            type="button"
            className="studio-icon"
            onClick={editor.split}
            disabled={!canSplit(now)}
            title="Dividir en el cursor (Ctrl+B)"
            aria-label="Dividir en el cursor"
          >
            <Scissors size={16} />
          </button>
          <button
            type="button"
            className="studio-icon"
            onClick={editor.duplicate}
            disabled={!editor.scene || plan.scenes.length >= MAX_SCENES}
            title="Duplicar la escena"
            aria-label="Duplicar la escena"
          >
            <Copy size={16} />
          </button>
          <button
            type="button"
            className="studio-icon"
            onClick={editor.removeSelected}
            disabled={!editor.selectedTextId && plan.scenes.length <= 1}
            title={editor.selectedTextId ? "Borrar el texto (Supr)" : "Borrar la escena (Supr)"}
            aria-label={editor.selectedTextId ? "Borrar el texto" : "Borrar la escena"}
          >
            <Trash size={16} />
          </button>
        </>
      )}
      labels={
        <>
          <TrackLabel height={textsHeight(texts.lanes)}>Textos</TrackLabel>
          <TrackLabel height={ROWS.video}>Video</TrackLabel>
          {cut.context.voice !== "none" && <TrackLabel height={ROWS.voice}>Voz</TrackLabel>}
          <TrackLabel height={ROWS.music}>Música</TrackLabel>
        </>
      }
    >
      {(pps) => (
        <>
          <TextsTrack editor={editor} pps={pps} layout={texts} />
          <VideoTrack editor={editor} pps={pps} />
          {cut.context.voice !== "none" && <VoiceTrack editor={editor} pps={pps} />}
          <MusicTrack editor={editor} pps={pps} />
        </>
      )}
    </TimelineFrame>
  );
}

type TextBox = {
  key: string;
  sceneKey: string;
  id: string;
  text: string;
  /** Seconds in the video. */
  from: number;
  until: number;
  lane: number;
};

const TEXT_LANE = 22;
const textsHeight = (lanes: number) => Math.max(ROWS.texts, 4 + lanes * TEXT_LANE);

/**
 * The texts of every scene placed in the video, each in the first row free at its start: two
 * texts on screen at the same time go one above the other instead of on top of each other.
 */
function layoutTexts(plan: EditPlan, starts: number[]): { boxes: TextBox[]; lanes: number } {
  const boxes: TextBox[] = plan.scenes.flatMap((scene, index) =>
    (scene.texts ?? []).map((text) => {
      const start = (starts[index] ?? 0) / EDIT_FPS;
      const id = text.id ?? text.text;
      return {
        key: `${scene.id}-${id}`,
        sceneKey: scene.id ?? String(index),
        id,
        text: text.text,
        from: start + Math.min(text.from, scene.seconds),
        until: start + Math.min(scene.seconds, text.until ?? scene.seconds),
        lane: 0,
      };
    }),
  );
  const ends: number[] = [];
  for (const box of [...boxes].sort((a, b) => a.from - b.from)) {
    const free = ends.findIndex((end) => end <= box.from + 0.01);
    box.lane = free === -1 ? ends.length : free;
    ends[box.lane] = box.until;
  }
  return { boxes, lanes: Math.max(1, ends.length) };
}

function TextsTrack({
  editor,
  pps,
  layout,
}: {
  editor: Editor;
  pps: number;
  layout: { boxes: TextBox[]; lanes: number };
}) {
  return (
    <div className="relative border-b border-bezel" style={{ height: textsHeight(layout.lanes) }}>
      {layout.boxes.map((box) => {
        const selected = box.id === editor.selectedTextId;
        return (
          <button
            key={box.key}
            type="button"
            onClick={() =>
              editor.selectText(box.sceneKey, box.id, Math.round(box.from * EDIT_FPS) + 6)
            }
            aria-pressed={selected}
            className={`absolute truncate rounded-sm px-1.5 text-left text-[11px] ${selected ? "bg-ink text-console" : "bg-tally-blue/25 text-ink hover:bg-tally-blue/40"}`}
            style={{
              top: 3 + box.lane * TEXT_LANE,
              height: TEXT_LANE - 2,
              left: box.from * pps + 1,
              width: Math.max(8, (box.until - box.from) * pps - 2),
            }}
            title={box.text}
          >
            {box.text}
          </button>
        );
      })}
    </div>
  );
}

/** Where a drop at `x` px of the track goes: before or after the scene under it. */
function dropIndex(scenes: readonly EditPlanScene[], starts: number[], x: number, pps: number) {
  const seconds = x / pps;
  for (let i = 0; i < scenes.length; i++) {
    const start = (starts[i] ?? 0) / EDIT_FPS;
    const length = scenes[i]?.seconds ?? 0;
    if (seconds < start + length) return seconds - start < length / 2 ? i : i + 1;
  }
  return scenes.length;
}

function VideoTrack({ editor, pps }: { editor: Editor; pps: number }) {
  const { plan, starts } = editor;
  const [dragging, setDragging] = useState<number | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const trim = useRef<Trim | null>(null);
  const full = plan.scenes.length >= MAX_SCENES;

  const accepts = (event: DragEvent) =>
    dragging !== null || (!full && event.dataTransfer.types.includes(ASSET_DRAG));
  const indexAt = (event: DragEvent<HTMLDivElement>) =>
    dropIndex(
      plan.scenes,
      starts,
      event.clientX - event.currentTarget.getBoundingClientRect().left,
      pps,
    );

  const startTrim = (event: PointerEvent, index: number, edge: "start" | "end") => {
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    trim.current = {
      index,
      edge,
      x: event.clientX,
      key: `trim-${index}-${edge}-${event.timeStamp}`,
    };
  };
  const moveTrim = (event: PointerEvent) => {
    const t = trim.current;
    if (t) editor.trim(t.index, t.edge, (event.clientX - t.x) / pps, t.key);
  };
  const endTrim = () => {
    trim.current = null;
  };

  const dropX =
    drop === null
      ? null
      : drop >= plan.scenes.length
        ? editor.total * pps
        : ((starts[drop] ?? 0) / EDIT_FPS) * pps;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the keyboard way is «+» in Material and the inspector
    <div
      className="relative border-b border-bezel"
      style={{ height: ROWS.video }}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = dragging !== null ? "move" : "copy";
        setDrop(indexAt(event));
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const at = indexAt(event);
        const ref = event.dataTransfer.getData(ASSET_DRAG);
        if (dragging !== null) {
          const to = at > dragging ? at - 1 : at;
          if (to !== dragging) editor.move(dragging, to);
        } else if (ref) {
          editor.insert(ref, at);
        }
        setDragging(null);
        setDrop(null);
      }}
    >
      {plan.scenes.map((scene, index) => {
        const id = scene.id ?? String(index);
        const left = ((starts[index] ?? 0) / EDIT_FPS) * pps;
        const w = scene.seconds * pps;
        const selected = index === editor.index && !editor.selectedTextId;
        const doubt = editor.doubtOf(scene);
        return (
          <div
            key={id}
            className={`group absolute top-1 bottom-1 ${dragging === index ? "opacity-40" : ""}`}
            style={{ left: left + 1, width: Math.max(4, w - 2) }}
          >
            <button
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", id);
                setDragging(index);
              }}
              onDragEnd={() => {
                setDragging(null);
                setDrop(null);
              }}
              onClick={() => editor.selectScene(id)}
              aria-pressed={selected}
              aria-label={`Escena ${index + 1}, ${scene.asset}, ${scene.seconds.toFixed(1).replace(".", ",")} s`}
              className={`relative h-full w-full cursor-grab overflow-hidden rounded-[3px] bg-panel-raised active:cursor-grabbing ${selected ? "ring-2 ring-ink" : doubt ? "ring-1 ring-tally-amber" : "ring-1 ring-black/40"}`}
            >
              <SceneStrip scene={scene} editor={editor} width={Math.max(4, w - 2)} pps={pps} />
              <span className="timecode absolute top-0.5 left-0.5 max-w-[calc(100%-4px)] truncate rounded-sm bg-black/70 px-1 text-[10px] text-ink">
                {index + 1} · {scene.asset}
                {(scene.speed ?? 1) !== 1 ? ` · ${String(scene.speed).replace(".", ",")}×` : ""}
              </span>
              {doubt ? (
                <span
                  className="absolute right-1 bottom-1 size-0 border-x-[5px] border-b-[9px] border-x-transparent border-b-tally-amber"
                  title={`Duda del control: ${doubt.problem}`}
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
                className={`absolute inset-y-0 z-10 w-2 cursor-ew-resize rounded-[2px] transition-colors hover:bg-ink ${selected ? "bg-ink/80" : "bg-transparent group-hover:bg-ink/40"} ${edge === "start" ? "left-0" : "right-0"}`}
                onPointerDown={(event) => startTrim(event, index, edge)}
                onPointerMove={moveTrim}
                onPointerUp={endTrim}
                onPointerCancel={endTrim}
              />
            ))}
          </div>
        );
      })}
      {dropX !== null && (
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-20 w-[3px] -translate-x-1/2 rounded-full bg-tally-blue"
          style={{ left: dropX }}
        />
      )}
    </div>
  );
}

/** The take along the block: a thumbnail every so often, from the second of the take it shows. */
function SceneStrip({
  scene,
  editor,
  width,
  pps,
}: {
  scene: EditPlanScene;
  editor: Editor;
  width: number;
  pps: number;
}) {
  const asset = editor.cut.assets[scene.asset];
  return (
    <Filmstrip
      frames={asset?.frames ?? []}
      aspect={asset && asset.height > 0 ? asset.width / asset.height : 16 / 9}
      height={ROWS.video - 8}
      width={width}
      pps={pps}
      from={asset?.kind === "video" ? scene.from : null}
      speed={scene.speed ?? 1}
    />
  );
}

function VoiceTrack({ editor, pps }: { editor: Editor; pps: number }) {
  const { plan, cut } = editor;
  const track = useMemo(() => editVoiceTrack(plan, cut.player.voice), [plan, cut.player.voice]);
  const empty =
    editor.voiceState === "stale"
      ? "Cambiaste el relato: generá la voz de nuevo (pestaña Audio)"
      : cut.context.voice === "uploaded"
        ? "Tu audio suena entero; «Preparar la voz» lo escucha para los subtítulos"
        : "Todavía sin voz: se genera en la pestaña Audio";
  return (
    <div className="relative border-b border-bezel" style={{ height: ROWS.voice }}>
      {track && track.clips.length > 0 ? (
        track.clips.map((clip, k) => {
          const seconds = clip.frames / EDIT_FPS;
          const words = track.words.filter((w) => w.part === k);
          return (
            <div
              key={clip.src}
              className="absolute top-1 bottom-1 overflow-hidden rounded-[3px] bg-tally-green/15 ring-1 ring-tally-green/40"
              style={{
                left: (clip.at / EDIT_FPS) * pps + 1,
                width: Math.max(4, seconds * pps - 2),
              }}
              title={words.map((w) => w.word).join(" ")}
            >
              <ClipWave
                src={url(cut.player.base, clip.src)}
                seconds={seconds}
                pps={pps}
                color="#3dd68c"
              />
              {wordsFit(words, clip.at / EDIT_FPS + seconds, pps) ? (
                words.map((w) => (
                  <span
                    key={`${w.start}-${w.word}`}
                    className="absolute bottom-0 whitespace-nowrap text-[10px] leading-3 text-ink"
                    style={{ left: (w.start - clip.at / EDIT_FPS) * pps + 2 }}
                  >
                    {w.word}
                  </span>
                ))
              ) : (
                <span className="absolute bottom-0 left-1 max-w-full truncate text-[10px] leading-3 text-ink">
                  {words.map((w) => w.word).join(" ")}
                </span>
              )}
            </div>
          );
        })
      ) : (
        <p className="flex h-full items-center px-3 text-[11px] text-ink-faint">{empty}</p>
      )}
    </div>
  );
}

function ClipWave({
  src,
  seconds,
  pps,
  color,
}: {
  src: string;
  seconds: number;
  pps: number;
  color: string;
}) {
  const wave = useWaveform(src);
  if (!wave) return null;
  return (
    <Waveform
      wave={wave}
      width={Math.max(4, seconds * pps - 2)}
      height={ROWS.voice - 8}
      pps={pps}
      color={color}
      loop={false}
    />
  );
}

function MusicTrack({ editor, pps }: { editor: Editor; pps: number }) {
  const { plan, cut, total } = editor;
  const src = cut.player.music ? url(cut.player.base, cut.player.music) : null;
  const wave = useWaveform(src);
  const volume = Math.round(plan.music.volume * 100);
  const label = plan.music.asset ? `${plan.music.asset} · tu música` : "Música del estudio";
  return (
    <div className="relative border-b border-bezel" style={{ height: ROWS.music }}>
      {src ? (
        <div
          className="absolute top-1 bottom-1 left-px overflow-hidden rounded-[3px] bg-tally-blue/10 ring-1 ring-tally-blue/35"
          style={{ width: Math.max(4, total * pps - 2) }}
        >
          {wave && (
            <Waveform
              wave={wave}
              width={Math.max(4, total * pps - 2)}
              height={ROWS.music - 8}
              pps={pps}
              color="#5bbcf5"
              gain={Math.max(0.15, plan.music.volume / 0.6)}
              loop
            />
          )}
          <span className="timecode absolute top-0.5 left-1 rounded-sm bg-black/60 px-1 text-[10px] text-ink">
            {label} · {volume} %
          </span>
        </div>
      ) : (
        <p className="flex h-full items-center px-3 text-[11px] text-ink-faint">
          La música del estudio se prepara con el material.
        </p>
      )}
    </div>
  );
}

"use client";

import {
  EDIT_FPS,
  type EditPlan,
  type EditPlanScene,
  editVoiceTrack,
  MAX_SCENES,
  nearestFrame,
} from "@radev/video";
import { Copy, Maximize2, Scissors, Trash, ZoomIn, ZoomOut } from "lucide-react";
import {
  type DragEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ASSET_DRAG } from "./edit-panels";
import { clock, type Editor } from "./editor-model";
import { usePlayerFrame } from "./use-editor-hooks";
import { useWaveform, Waveform } from "./waveform";

// The timeline (ADR 0037, like CapCut): the whole width under the player, in tracks. Texts on top,
// the video (one block per scene, as long as it lasts, with its takes as a strip of thumbnails), the
// voice (each part with its words) and the music (its wave, repeated as it loops). A ruler to jump
// and drag the playhead; zoom with the buttons or Ctrl+wheel. A scene is dragged to reorder and its
// edges trim; a take or photo dragged from «Material» comes in as a new scene where it is dropped.

const LABELS = "w-[5.5rem]";
const RULER = 22;
const ROWS = { texts: 28, video: 60, voice: 40, music: 34 } as const;
const MAX_ZOOM = 16;
const TAIL = 48;
/** Ruler steps, in seconds: the smallest one with at least 64 px between marks. */
const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60];

/** A ruler mark: 0:07, and 0:07,5 for the half-second marks of the closest zoom. */
function rulerLabel(seconds: number) {
  const whole = Math.floor(seconds);
  const half = seconds - whole >= 0.25 ? ",5" : "";
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}${half}`;
}

type Trim = { index: number; edge: "start" | "end"; x: number; key: string };

const url = (base: string, path: string) => (path.startsWith("/") ? path : `${base}${path}`);

export function EditTimeline({ editor }: { editor: Editor }) {
  const { plan, cut, starts, total } = editor;
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const anchor = useRef<{ seconds: number; x: number } | null>(null);
  const { frame, playing } = usePlayerFrame(editor.playerRef);

  const fit = Math.max(4, (width - TAIL) / Math.max(1, total));
  const pps = fit * zoom;
  const inner = total * pps + TAIL;
  const now = frame / EDIT_FPS;
  const texts = useMemo(() => layoutTexts(plan, starts), [plan, starts]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const zoomTo = (next: number, at?: { seconds: number; x: number }) => {
    const el = scroller.current;
    const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
    anchor.current = at ?? (el ? { seconds: now, x: now * pps - el.scrollLeft } : null);
    setZoom(clamped);
  };
  // After zooming, the second under the mouse (or the playhead) stays where it was.
  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a) return;
    el.scrollLeft = Math.max(0, a.seconds * pps - a.x);
    anchor.current = null;
  }, [pps]);

  // Ctrl+wheel zooms (a native listener: React's wheel events cannot stop the page's zoom).
  const wheel = useRef({ zoom, pps });
  wheel.current = { zoom, pps };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const x = event.clientX - el.getBoundingClientRect().left;
      const seconds = (el.scrollLeft + x) / wheel.current.pps;
      const next = Math.min(
        MAX_ZOOM,
        Math.max(1, wheel.current.zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15)),
      );
      anchor.current = { seconds, x };
      setZoom(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Playing, the view follows the playhead.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !playing) return;
    const x = now * pps;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 24)
      el.scrollLeft = Math.max(0, x - 24);
  }, [now, pps, playing]);

  // The ruler: a click jumps, a drag scrubs.
  const scrubbing = useRef(false);
  const scrubTo = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const seconds = Math.min(total, Math.max(0, (event.clientX - box.left) / pps));
    editor.seek(Math.min(Math.round(seconds * EDIT_FPS), Math.round(total * EDIT_FPS) - 1));
  };

  const step = STEPS.find((s) => s * pps >= 64) ?? 60;
  const marks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);

  const canSplit = (() => {
    const s = editor.scene;
    if (!s) return false;
    const start = (starts[editor.index] ?? 0) / EDIT_FPS;
    return now > start + 0.5 && now < start + s.seconds - 0.5;
  })();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-bezel px-2">
        <button
          type="button"
          className="studio-icon"
          onClick={editor.split}
          disabled={!canSplit}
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
        <span className="timecode ml-3 text-xs text-ink-dim">
          <span className="text-ink">{clock(now)}</span> / {clock(total)}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            className="studio-icon"
            onClick={() => zoomTo(zoom / 1.5)}
            disabled={zoom <= 1}
            aria-label="Alejar"
          >
            <ZoomOut size={16} />
          </button>
          <input
            type="range"
            aria-label="Zoom de la línea de tiempo"
            min={0}
            max={100}
            value={Math.round((Math.log(zoom) / Math.log(MAX_ZOOM)) * 100)}
            onChange={(e) => zoomTo(MAX_ZOOM ** (Number(e.currentTarget.value) / 100))}
            className="w-28 accent-[var(--color-ink)]"
          />
          <button
            type="button"
            className="studio-icon"
            onClick={() => zoomTo(zoom * 1.5)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Acercar"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            className="studio-icon"
            onClick={() => zoomTo(1, { seconds: 0, x: 0 })}
            title="Ver todo el video"
            aria-label="Ver todo el video"
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className={`${LABELS} shrink-0 border-r border-bezel text-[11px] text-ink-faint`}>
          <div style={{ height: RULER }} />
          <TrackLabel height={textsHeight(texts.lanes)}>Textos</TrackLabel>
          <TrackLabel height={ROWS.video}>Video</TrackLabel>
          {cut.context.voice !== "none" && <TrackLabel height={ROWS.voice}>Voz</TrackLabel>}
          <TrackLabel height={ROWS.music}>Música</TrackLabel>
        </div>
        <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
          <div className="relative select-none" style={{ width: inner }}>
            <div
              className="relative cursor-pointer border-b border-bezel"
              style={{ height: RULER, width: total * pps }}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                scrubbing.current = true;
                scrubTo(event);
              }}
              onPointerMove={(event) => scrubbing.current && scrubTo(event)}
              onPointerUp={() => {
                scrubbing.current = false;
              }}
              onPointerCancel={() => {
                scrubbing.current = false;
              }}
            >
              {marks.map((m) => (
                <span
                  key={m}
                  className="timecode absolute top-0 h-full border-l border-bezel-strong pl-1 text-[10px] leading-[22px] text-ink-faint"
                  style={{ left: m * pps }}
                >
                  {rulerLabel(m)}
                </span>
              ))}
            </div>

            <TextsTrack editor={editor} pps={pps} layout={texts} />
            <VideoTrack editor={editor} pps={pps} />
            {cut.context.voice !== "none" && <VoiceTrack editor={editor} pps={pps} />}
            <MusicTrack editor={editor} pps={pps} />

            <div
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-tally-red"
              style={{ left: Math.min(now, total) * pps }}
            >
              <span className="absolute -top-px -left-[5px] h-2.5 w-[11px] rounded-b-sm bg-tally-red" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TrackLabel({ height, children }: { height: number; children: string }) {
  return (
    <div className="flex items-center border-b border-bezel px-3" style={{ height }}>
      {children}
    </div>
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
              <Filmstrip scene={scene} editor={editor} width={Math.max(4, w - 2)} pps={pps} />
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
function Filmstrip({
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
  const height = ROWS.video - 8;
  const aspect = asset && asset.height > 0 ? asset.width / asset.height : 16 / 9;
  const tile = Math.round(height * Math.min(1.78, Math.max(0.56, aspect)));
  const count = Math.max(1, Math.ceil(width / tile));
  const speed = scene.speed ?? 1;
  return (
    <span className="absolute inset-0 flex">
      {Array.from({ length: count }, (_, i) => {
        const at = asset?.kind === "video" ? scene.from + ((i + 0.5) * tile * speed) / pps : 0;
        const thumb = nearestFrame(asset?.frames ?? [], at);
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: tiles are positions along the block
            key={i}
            className="h-full shrink-0 bg-cover bg-center"
            style={{ width: tile, backgroundImage: thumb ? `url(${thumb.url})` : undefined }}
          />
        );
      })}
    </span>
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

/** About how wide a word is at 10 px, in px. */
const WORD_PX = 5.6;

/**
 * Whether every word fits in the room up to the next one (or the end of its part): then each goes
 * under its moment; if not, the part shows its sentence, so words never overlap or get cut.
 */
function wordsFit(words: readonly { word: string; start: number }[], end: number, pps: number) {
  return words.every((w, i) => {
    const next = words[i + 1]?.start ?? end;
    return (next - w.start) * pps - 3 >= (w.word.length + 1) * WORD_PX;
  });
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

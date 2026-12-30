"use client";

import { EDIT_FPS, nearestFrame } from "@radev/video";
import type { PlayerRef } from "@remotion/player";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { clock } from "./editor-model";
import { usePlayerFrame } from "./use-editor-hooks";

// What the two timelines share (the one of the takes, ADR 0037, and the on-camera one, ADR 0053):
// the bar with the zoom, a ruler to jump and drag the playhead, and the tracks scrolling with it.

const LABELS = "w-[5.5rem]";
export const RULER = 22;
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

export function TimelineFrame({
  playerRef,
  total,
  onSeek,
  tools,
  labels,
  children,
}: {
  playerRef: RefObject<PlayerRef | null>;
  /** How long the video is, in seconds. */
  total: number;
  onSeek: (frame: number) => void;
  /** The buttons on the left of the bar; `now`, the second the player is on. */
  tools: (now: number) => ReactNode;
  labels: ReactNode;
  /** The tracks, at `pps` pixels per second. */
  children: (pps: number) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const anchor = useRef<{ seconds: number; x: number } | null>(null);
  const { frame, playing } = usePlayerFrame(playerRef);

  const fit = Math.max(4, (width - TAIL) / Math.max(1, total));
  const pps = fit * zoom;
  const inner = total * pps + TAIL;
  const now = frame / EDIT_FPS;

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
    onSeek(Math.min(Math.round(seconds * EDIT_FPS), Math.round(total * EDIT_FPS) - 1));
  };

  const step = STEPS.find((s) => s * pps >= 64) ?? 60;
  const marks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-bezel px-2">
        {tools(now)}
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

      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <div className={`${LABELS} shrink-0 border-r border-bezel text-[11px] text-ink-faint`}>
          <div style={{ height: RULER }} />
          {labels}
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

            {children(pps)}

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

export function TrackLabel({ height, children }: { height: number; children: string }) {
  return (
    <div className="flex items-center border-b border-bezel px-3" style={{ height }}>
      {children}
    </div>
  );
}

/** A video along a block: a thumbnail every so often, from the second it shows there. */
export function Filmstrip({
  frames,
  aspect,
  height,
  width,
  pps,
  from,
  speed = 1,
}: {
  frames: readonly { at: number; url: string }[];
  aspect: number;
  height: number;
  width: number;
  pps: number;
  /** The second where the block starts; null: a photo. */
  from: number | null;
  speed?: number;
}) {
  const tile = Math.round(height * Math.min(1.78, Math.max(0.56, aspect)));
  const count = Math.max(1, Math.ceil(width / tile));
  return (
    <span className="absolute inset-0 flex">
      {Array.from({ length: count }, (_, i) => {
        const at = from === null ? 0 : from + ((i + 0.5) * tile * speed) / pps;
        const thumb = nearestFrame(frames, at);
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

/** About how wide a word is at 10 px, in px. */
const WORD_PX = 5.6;

/**
 * Whether every word fits in the room up to the next one (or the end of its part): then each goes
 * under its moment; if not, the part shows its sentence, so words never overlap or get cut.
 */
export function wordsFit(
  words: readonly { word: string; start: number }[],
  end: number,
  pps: number,
) {
  return words.every((w, i) => {
    const next = words[i + 1]?.start ?? end;
    return (next - w.start) * pps - 3 >= (w.word.length + 1) * WORD_PX;
  });
}

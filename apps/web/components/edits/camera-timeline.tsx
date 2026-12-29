"use client";

import {
  CAMERA_BIG_MAX,
  CAMERA_EFFECT_LABELS,
  CAMERA_LABEL_MAX,
  CAMERA_SIGN_MAX,
  type CameraEffectKind,
  type CameraPlanDoc,
  cameraEffectKindSchema,
  cameraVideoFrames,
  EDIT_FPS,
  endingWord,
  landingWord,
  moveItem,
  setBigText,
  setCameraEffect,
  setCameraLabel,
  setCameraMove,
  setCameraText,
  setSignText,
  stretchItem,
  type TimelineItem,
  trimRange,
} from "@radev/video";
import type { PlayerRef } from "@remotion/player";
import { Trash } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CameraCutSource, CameraCutView } from "@/lib/camera-cut";
import { Filmstrip, TimelineFrame, TrackLabel, wordsFit } from "./timeline-frame";
import { useWaveform, Waveform } from "./waveform";

// The timeline of an on-camera video (ADR 0053, step 4): what the AI decided, in tracks, to be moved
// by hand. A block dragged lands on a word (`landingWord`), and an edge, on the end of one.

export type Picked = TimelineItem | { kind: "cover"; at: number } | null;

type Range = { first: number; last: number };
type Block = {
  key: string;
  /** What it moves; null: it is only shown (it is placed by its words). */
  item: TimelineItem | null;
  text: string;
  from: number;
  frames: number;
  /** It is in the cut, but something else takes its place and it is not drawn. */
  unseen?: boolean;
  lane: number;
  /** It is a moment, not a stretch: its name can use this room, in frames, to be read. */
  room?: number;
};

const ROWS = { camera: 28, covers: 34, cuts: 52, effects: 26, voice: 38, music: 26 } as const;
const LANE = 22;
/** What the name of an effect takes. */
const NAME_PX = 92;
/** The browser decodes the whole recording to draw its wave: not a long one. */
const WAVE_SECONDS = 300;

/** The studio's music is made in the browser: its address is already a whole one (`blob:`). */
const url = (base: string, path: string) => (/^(\/|blob:)/.test(path) ? path : `${base}${path}`);
const comma = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const sameItem = (a: Picked, b: TimelineItem | null) =>
  a !== null &&
  b !== null &&
  a.kind === b.kind &&
  (a.kind === "hook" || ("at" in b && a.at === b.at));

export function CameraTimeline({
  view,
  plan,
  source,
  playerRef,
  range,
  picked,
  spokenAt,
  onPick,
  onSelect,
  onChange,
  onRemove,
  onKeep,
}: {
  view: CameraCutView;
  plan: CameraPlanDoc;
  source: CameraCutSource;
  playerRef: RefObject<PlayerRef | null>;
  /** The words selected in the transcript. */
  range: Range | null;
  picked: Picked;
  /** The word being said on a frame. */
  spokenAt: (frame: number) => number | null;
  onPick: (picked: Picked) => void;
  /** Selects words: a piece is its words. */
  onSelect: (range: Range) => void;
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc, merge?: string) => void;
  /** Takes out what is picked, or the selected words. */
  onRemove: () => void;
  onKeep: (range: Range, keep: boolean) => void;
}) {
  const { player } = view;
  const { transcript } = source;
  const clips = source.catalog.clips;
  const total = cameraVideoFrames(player) / EDIT_FPS;
  const words = useMemo(
    () => view.phrases.flatMap((p) => p.words).filter((w) => w.frame !== null),
    [view.phrases],
  );
  const frameOf = useMemo(() => new Map(words.map((w) => [w.id, w.frame ?? 0])), [words]);
  const texts = useMemo(() => textBlocks(plan, player, frameOf), [plan, player, frameOf]);
  const camera = useMemo(() => cameraBlocks(plan, player, frameOf), [plan, player, frameOf]);
  const effects = useMemo(() => effectBlocks(plan, player, frameOf), [plan, player, frameOf]);
  const lanes = Math.max(1, ...texts.map((t) => t.lane + 1));
  const textsHeight = 6 + lanes * LANE;

  const seek = (frame: number) => {
    playerRef.current?.pause();
    playerRef.current?.seekTo(frame);
  };
  const pick = (block: Block) => {
    if (block.item) onPick(block.item);
    // A little in: at its first frame a text is still coming in.
    seek(Math.min(Math.round(total * EDIT_FPS) - 1, block.from + Math.min(8, block.frames >> 1)));
  };

  /** What a drag of a block would do: where it would be, and the plan with it. */
  const drop = (block: Block, edge: "move" | "end", frames: number) => {
    const { item } = block;
    if (!item) return null;
    if (edge === "end") {
      const until = endingWord(plan, transcript, item, block.from + block.frames + frames);
      if (until === null) return null;
      return {
        item,
        next: (p: CameraPlanDoc) => stretchItem(p, item, until),
        hint: `hasta «${wordText(view, until)}»`,
        from: block.from,
      };
    }
    const to = landingWord(plan, transcript, clips, item, block.from + frames);
    if (to === null || item.kind === "hook") return null;
    return {
      item: { ...item, at: to },
      next: (p: CameraPlanDoc) => moveItem(p, transcript, item, to),
      hint: `en «${wordText(view, to)}»`,
      from: frameOf.get(to) ?? block.from,
    };
  };
  /** With the arrows: to the word before or after. */
  const nudge = (block: Block, by: -1 | 1) => {
    const { item } = block;
    if (!item || item.kind === "hook") return;
    const start = words.findIndex((w) => w.id === item.at);
    for (let i = start + by; words[i]; i += by) {
      const frame = words[i]?.frame ?? 0;
      const to = landingWord(plan, transcript, clips, item, frame);
      if (to === null || (to - item.at) * by <= 0) continue;
      onChange((p) => moveItem(p, transcript, item, to));
      onPick({ ...item, at: to });
      seek(frameOf.get(to) ?? 0);
      return;
    }
  };
  const track = (blocks: Block[], pps: number, tone: string, lane = 0) =>
    blocks.map((block) => (
      <DragBlock
        key={block.key}
        block={block}
        pps={pps}
        tone={tone}
        top={3 + (lane || block.lane * LANE)}
        selected={sameItem(picked, block.item)}
        onPick={() => pick(block)}
        onNudge={(by) => nudge(block, by)}
        preview={(edge, frames) => drop(block, edge, frames)}
        onDrop={(edge, frames) => {
          const result = drop(block, edge, frames);
          if (!result) return;
          onChange(result.next);
          onPick(result.item);
          seek(result.from + 8);
        }}
      />
    ));

  return (
    <section
      aria-label="Línea de tiempo"
      className="flex flex-col overflow-hidden rounded-md border border-bezel bg-console"
    >
      <TimelineFrame
        playerRef={playerRef}
        total={total}
        onSeek={seek}
        tools={(now) => (
          <Tools
            plan={plan}
            picked={picked}
            word={spokenAt(Math.round(now * EDIT_FPS)) ?? words[0]?.id ?? null}
            range={range}
            onPick={onPick}
            onChange={onChange}
            onRemove={onRemove}
          />
        )}
        labels={
          <>
            <TrackLabel height={textsHeight}>Textos</TrackLabel>
            <TrackLabel height={ROWS.camera}>Cámara</TrackLabel>
            {view.covers.length > 0 && <TrackLabel height={ROWS.covers}>Tomas</TrackLabel>}
            <TrackLabel height={ROWS.cuts}>Cortes</TrackLabel>
            <TrackLabel height={ROWS.effects}>Efectos</TrackLabel>
            <TrackLabel height={ROWS.voice}>Voz</TrackLabel>
            <TrackLabel height={ROWS.music}>Música</TrackLabel>
          </>
        }
      >
        {(pps) => (
          <>
            <Track height={textsHeight}>
              {track(texts, pps, "bg-tally-blue/25 text-ink hover:bg-tally-blue/40")}
            </Track>
            <Track height={ROWS.camera}>
              {track(camera, pps, "bg-tally-green/20 text-ink hover:bg-tally-green/35")}
              {camera.length === 0 && (
                <Empty>La cámara queda como se grabó. Sumá un acercamiento con «Cámara».</Empty>
              )}
            </Track>
            {view.covers.length > 0 && (
              <Track height={ROWS.covers}>
                <Covers
                  view={view}
                  frameOf={frameOf}
                  source={source}
                  pps={pps}
                  picked={picked}
                  onPick={(cover, frame) => {
                    onPick({ kind: "cover", at: cover });
                    seek(frame);
                  }}
                />
              </Track>
            )}
            <Track height={ROWS.cuts}>
              <Cuts
                view={view}
                plan={plan}
                source={source}
                frameOf={frameOf}
                pps={pps}
                range={range}
                onSelect={(piece, frame) => {
                  onPick(null);
                  onSelect(piece);
                  seek(frame);
                }}
                onKeep={onKeep}
              />
            </Track>
            <Track height={ROWS.effects}>
              {track(effects, pps, "bg-tally-amber/25 text-ink hover:bg-tally-amber/40")}
              {effects.length === 0 && <Empty>Sin transiciones ni efectos.</Empty>}
            </Track>
            <Track height={ROWS.voice}>
              <Voice view={view} source={source} pps={pps} />
            </Track>
            <Track height={ROWS.music}>
              <Music view={view} seconds={total} pps={pps} />
            </Track>
          </>
        )}
      </TimelineFrame>
    </section>
  );
}

const wordText = (view: CameraCutView, id: number) =>
  view.phrases.flatMap((p) => p.words).find((w) => w.id === id)?.text ?? "?";

function Track({ height, children }: { height: number; children: ReactNode }) {
  return (
    <div className="relative border-b border-bezel" style={{ height }}>
      {children}
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="flex h-full items-center px-3 text-[11px] text-ink-faint">{children}</p>;
}

/** The texts, each in the first row free: two at the same time go one above the other. */
function textBlocks(
  plan: CameraPlanDoc,
  player: CameraCutView["player"],
  frameOf: ReadonlyMap<number, number>,
): Block[] {
  const blocks: Block[] = [];
  const add = (
    key: string,
    item: TimelineItem | null,
    text: string,
    span: { from: number; frames: number } | undefined,
  ) => {
    const from = item && item.kind !== "hook" ? frameOf.get(item.at) : span?.from;
    if (from === undefined) return;
    blocks.push({
      key,
      item,
      text,
      from: span?.from ?? from,
      frames: span?.frames ?? EDIT_FPS,
      unseen: !span,
      lane: 0,
    });
  };
  if (plan.hook) {
    const span = player.hook
      ? { from: 0, frames: player.hook.frames }
      : player.behind.find((b) => b.at === null);
    if (span) add("hook", { kind: "hook" }, plan.hook, span);
  }
  for (const big of plan.big ?? []) {
    const span = player.behind.find((b) => b.at === big.at);
    add(`big-${big.at}`, { kind: "big", at: big.at }, big.text, span);
  }
  for (const sign of plan.signs ?? []) {
    const span = player.signs.find((s) => s.from === frameOf.get(sign.at));
    add(`sign-${sign.at}`, { kind: "sign", at: sign.at }, sign.text, span);
  }
  for (const label of plan.labels ?? []) {
    const span = player.labels?.find((l) => l.at === label.at);
    add(`label-${label.at}`, { kind: "label", at: label.at }, label.text, span);
  }
  for (const graphic of plan.graphics ?? []) {
    const span = player.graphics?.find((g) => g.at === graphic.at);
    const name = `Gráfico: ${graphic.why || graphic.shows}`;
    add(`graphic-${graphic.at}`, { kind: "graphic", at: graphic.at }, name, span);
  }
  if (player.steps) {
    add("steps", null, `Pasos: ${player.steps.items.map((s) => s.text).join(", ")}`, player.steps);
  }
  if (player.compare) add("compare", null, "Comparación", player.compare);
  if (player.closing) {
    add("closing", null, player.closing.text || "Cierre", player.closing);
  }
  const ends: number[] = [];
  for (const block of blocks.sort((a, b) => a.from - b.from)) {
    const free = ends.findIndex((end) => end <= block.from);
    block.lane = free === -1 ? ends.length : free;
    ends[block.lane] = block.from + block.frames;
  }
  return blocks;
}

/** Each decision of the camera until the next one; in a cut from before, what the rule does. */
function cameraBlocks(
  plan: CameraPlanDoc,
  player: CameraCutView["player"],
  frameOf: ReadonlyMap<number, number>,
): Block[] {
  const talk = player.pieces.reduce((last, p) => Math.max(last, p.from + p.frames), 0);
  if (!plan.camera) {
    return player.shots.map((shot, i) => ({
      key: `shot-${shot.at}`,
      item: null,
      text: `${comma(shot.zoom)}×`,
      from: shot.at,
      frames: Math.max(1, (player.shots[i + 1]?.at ?? talk) - shot.at),
      lane: 0,
    }));
  }
  const moves = plan.camera.flatMap((move) => {
    const from = frameOf.get(move.at);
    return from === undefined ? [] : [{ move, from }];
  });
  return moves.map(({ move, from }, i) => {
    const next = moves[i + 1]?.from ?? talk;
    const until = move.until === null ? undefined : frameOf.get(move.until);
    const end = until === undefined ? next : Math.min(next, until + EDIT_FPS / 3);
    return {
      key: `camera-${move.at}`,
      item: { kind: "camera" as const, at: move.at },
      text: move.zoom === 1 ? "Abierto" : `${comma(move.zoom)}×`,
      from,
      frames: Math.max(4, end - from),
      lane: 0,
    };
  });
}

function effectBlocks(
  plan: CameraPlanDoc,
  player: CameraCutView["player"],
  frameOf: ReadonlyMap<number, number>,
): Block[] {
  if (!plan.effects) {
    return [...(player.transitions ?? []), ...player.accents].map((cue) => ({
      key: `cue-${cue.kind}-${cue.at}`,
      item: null,
      text: CAMERA_EFFECT_LABELS[cue.kind as CameraEffectKind]?.name ?? cue.kind,
      from: cue.at,
      frames: EDIT_FPS,
      lane: 0,
    }));
  }
  return plan.effects.flatMap((effect, i) => {
    const from = frameOf.get(effect.at);
    if (from === undefined) return [];
    return [
      {
        key: `effect-${effect.at}`,
        item: { kind: "effect" as const, at: effect.at },
        text: CAMERA_EFFECT_LABELS[effect.kind].name,
        from,
        room: (frameOf.get(plan.effects?.[i + 1]?.at ?? -1) ?? from + 10 * EDIT_FPS) - from,
        frames: EDIT_FPS,
        lane: 0,
      },
    ];
  });
}

type Drop = { hint: string; from: number } | null;
type Drag = { edge: "move" | "end"; x: number; moved: number };

/** A block: a click picks it, a drag moves it, its right edge says until when. */
function DragBlock({
  block,
  pps,
  tone,
  top,
  selected,
  onPick,
  onNudge,
  preview,
  onDrop,
}: {
  block: Block;
  pps: number;
  tone: string;
  top: number;
  selected: boolean;
  onPick: () => void;
  onNudge: (by: -1 | 1) => void;
  preview: (edge: "move" | "end", frames: number) => Drop;
  onDrop: (edge: "move" | "end", frames: number) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false);
  const kind = block.item?.kind;
  const moves = kind !== undefined && kind !== "hook";
  const stretches = kind !== undefined && kind !== "effect";
  const active = drag && Math.abs(drag.moved) > 3 ? drag : null;
  const frames = (px: number) => Math.round((px / pps) * EDIT_FPS);
  const landing = active ? preview(active.edge, frames(active.moved)) : null;

  const start = (event: PointerEvent, edge: "move" | "end") => {
    dragged.current = false;
    if (event.button !== 0 || (edge === "move" && !moves)) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ edge, x: event.clientX, moved: 0 });
  };
  const move = (event: PointerEvent) =>
    setDrag((d) => (d ? { ...d, moved: event.clientX - d.x } : d));
  const end = (event: PointerEvent) => {
    if (!drag) return;
    const moved = event.clientX - drag.x;
    setDrag(null);
    if (Math.abs(moved) <= 3) return;
    dragged.current = true;
    onDrop(drag.edge, frames(moved));
  };
  const handlers = {
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: () => setDrag(null),
  };

  const left = (block.from / EDIT_FPS) * pps + 1;
  const width = Math.max(
    10,
    (block.frames / EDIT_FPS) * pps - 2,
    Math.min(NAME_PX, ((block.room ?? 0) / EDIT_FPS) * pps - 2),
  );
  return (
    <div
      className={`group absolute ${active ? "z-20" : selected ? "z-10" : ""}`}
      style={{
        top,
        height: LANE - 2,
        left: left + (active?.edge === "move" ? active.moved : 0),
        width: Math.max(10, width + (active?.edge === "end" ? active.moved : 0)),
      }}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${NAMES[kind ?? "other"]}: ${block.text}`}
        title={block.unseen ? `${block.text} (no se ve: hay otra cosa en su lugar)` : block.text}
        className={`block h-full w-full touch-none truncate rounded-sm px-1.5 text-left text-[11px] ${moves ? "cursor-grab active:cursor-grabbing" : ""} ${selected ? "bg-ink text-console" : tone} ${block.unseen ? "opacity-50" : ""}`}
        onPointerDown={(event) => start(event, "move")}
        {...handlers}
        onClick={() => {
          if (!dragged.current) onPick();
          dragged.current = false;
        }}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          onNudge(event.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        {block.text}
      </button>
      {stretches && (
        <Edge
          side="end"
          selected={selected}
          onPointerDown={(event) => start(event, "end")}
          {...handlers}
        />
      )}
      {active && <Hint>{landing ? landing.hint : "ahí no puede ir"}</Hint>}
    </div>
  );
}

const NAMES: Record<TimelineItem["kind"] | "other", string> = {
  hook: "Comienzo",
  big: "Palabra gigante",
  sign: "Cartel",
  label: "Texto",
  graphic: "Gráfico",
  camera: "Cámara",
  effect: "Efecto",
  other: "Bloque",
};

function Hint({ children }: { children: string }) {
  return (
    <span className="pointer-events-none absolute top-0 left-full z-30 ml-2 whitespace-nowrap rounded-sm bg-ink px-1.5 text-[11px] leading-5 text-console">
      {children}
    </span>
  );
}

function Edge({
  side,
  selected,
  ...handlers
}: {
  side: "start" | "end";
  selected: boolean;
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onPointerCancel: () => void;
}) {
  return (
    <span
      aria-hidden
      className={`absolute inset-y-0 z-10 w-2 cursor-ew-resize touch-none rounded-[2px] hover:bg-ink ${selected ? "bg-ink/80" : "bg-transparent group-hover:bg-ink/40"} ${side === "start" ? "left-0" : "right-0"}`}
      {...handlers}
    />
  );
}

/** The pieces of the recording that stayed; the edges take in or leave out whole words. */
function Cuts({
  view,
  plan,
  source,
  frameOf,
  pps,
  range,
  onSelect,
  onKeep,
}: {
  view: CameraCutView;
  plan: CameraPlanDoc;
  source: CameraCutSource;
  frameOf: ReadonlyMap<number, number>;
  pps: number;
  range: Range | null;
  onSelect: (piece: Range, frame: number) => void;
  onKeep: (range: Range, keep: boolean) => void;
}) {
  const [trim, setTrim] = useState<{
    first: number;
    edge: "start" | "end";
    x: number;
    moved: number;
  } | null>(null);
  const change = trim
    ? trimRange(
        plan,
        source.transcript,
        trim.first,
        trim.edge,
        Math.round((trim.moved / pps) * EDIT_FPS),
      )
    : null;
  const { pieces, people } = view.player;
  return pieces.map((piece, index) => {
    const line = view.lines.find((l) => l.frame === piece.from);
    const words = plan.pieces.find(
      (p) => frameOf.has(p.first) && pieceAt(pieces, frameOf.get(p.first)) === index,
    );
    const asset = source.assets.find((a) => a.id === people[piece.person]?.asset);
    const width = Math.max(4, (piece.frames / EDIT_FPS) * pps - 2);
    if (!words) return null;
    const selected = range?.first === words.first && range.last === words.last;
    const trimming = trim?.first === words.first ? trim : null;
    const handlers = (edge: "start" | "end") => ({
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        setTrim({ first: words.first, edge, x: event.clientX, moved: 0 });
      },
      onPointerMove: (event: PointerEvent) =>
        setTrim((t) => (t ? { ...t, moved: event.clientX - t.x } : t)),
      onPointerUp: () => {
        setTrim(null);
        if (change && trimming) onKeep(change, change.keep);
      },
      onPointerCancel: () => setTrim(null),
    });
    return (
      <div
        key={words.first}
        className={`group absolute top-1 bottom-1 ${trimming ? "z-20" : ""}`}
        style={{ left: (piece.from / EDIT_FPS) * pps + 1, width }}
      >
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`Corte ${index + 1}: ${line?.text ?? ""}`}
          title={line?.text}
          onClick={() => onSelect({ first: words.first, last: words.last }, piece.from)}
          className={`relative h-full w-full overflow-hidden rounded-[3px] bg-panel-raised ${selected ? "ring-2 ring-ink" : "ring-1 ring-black/40"}`}
        >
          <Filmstrip
            frames={asset?.frames ?? []}
            aspect={asset?.height ? (asset.width ?? 9) / asset.height : 9 / 16}
            height={ROWS.cuts - 8}
            width={width}
            pps={pps}
            from={piece.source / EDIT_FPS}
          />
          <span className="timecode absolute top-0.5 left-0.5 rounded-sm bg-black/70 px-1 text-[10px] text-ink">
            {index + 1}
          </span>
        </button>
        <Edge side="start" selected={selected} {...handlers("start")} />
        <Edge side="end" selected={selected} {...handlers("end")} />
        {trimming && Math.abs(trimming.moved) > 3 && (
          <Hint>
            {change
              ? `${change.keep ? "vuelve" : "sale"} «${rangeText(view, change)}»`
              : "hasta la próxima palabra"}
          </Hint>
        )}
      </div>
    );
  });
}

const pieceAt = (pieces: CameraCutView["player"]["pieces"], frame: number | undefined) =>
  frame === undefined ? -1 : pieces.findIndex((p) => frame >= p.from && frame < p.from + p.frames);

function rangeText(view: CameraCutView, range: Range) {
  const text = view.phrases
    .flatMap((p) => p.words)
    .filter((w) => w.id >= range.first && w.id <= range.last)
    .map((w) => w.text)
    .join(" ");
  return text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text;
}

function Covers({
  view,
  frameOf,
  source,
  pps,
  picked,
  onPick,
}: {
  view: CameraCutView;
  frameOf: ReadonlyMap<number, number>;
  source: CameraCutSource;
  pps: number;
  picked: Picked;
  onPick: (at: number, frame: number) => void;
}) {
  return view.covers.map((cover) => {
    const from = frameOf.get(cover.first);
    const shown = view.player.covers.find((c) => c.from === from);
    if (from === undefined || !shown) return null;
    const asset = source.assets.find((a) => a.ref === cover.ref);
    const width = Math.max(6, (shown.frames / EDIT_FPS) * pps - 2);
    const selected = picked?.kind === "cover" && picked.at === cover.first;
    return (
      <button
        key={cover.first}
        type="button"
        aria-pressed={selected}
        aria-label={`Toma ${cover.ref}: ${cover.shows}`}
        title={cover.shows}
        onClick={() => onPick(cover.first, from + 2)}
        className={`absolute top-1 bottom-1 overflow-hidden rounded-[3px] bg-panel-raised ${selected ? "ring-2 ring-ink" : "ring-1 ring-black/40"}`}
        style={{ left: (from / EDIT_FPS) * pps + 1, width }}
      >
        <Filmstrip
          frames={asset?.frames ?? []}
          aspect={asset?.height ? (asset.width ?? 16) / asset.height : 16 / 9}
          height={ROWS.covers - 8}
          width={width}
          pps={pps}
          from={shown.kind === "video" ? shown.source / EDIT_FPS : null}
        />
      </button>
    );
  });
}

function Voice({
  view,
  source,
  pps,
}: {
  view: CameraCutView;
  source: CameraCutSource;
  pps: number;
}) {
  const { pieces, people, base } = view.player;
  return pieces.map((piece, index) => {
    const person = people[piece.person];
    const asset = source.assets.find((a) => a.id === person?.asset);
    const start = piece.from / EDIT_FPS;
    const seconds = piece.frames / EDIT_FPS;
    const words = view.phrases
      .flatMap((p) => p.words)
      .filter((w) => pieceAt(pieces, w.frame ?? undefined) === index)
      .map((w) => ({ id: w.id, word: w.text, start: (w.frame ?? 0) / EDIT_FPS }));
    const fits = wordsFit(words, start + seconds, pps);
    return (
      <div
        key={piece.from}
        className="absolute top-1 bottom-1 overflow-hidden rounded-[3px] bg-tally-green/15 ring-1 ring-tally-green/40"
        style={{ left: start * pps + 1, width: Math.max(4, seconds * pps - 2) }}
      >
        {person && (asset?.seconds ?? Number.POSITIVE_INFINITY) <= WAVE_SECONDS && (
          <PieceWave
            src={url(base, person.src)}
            from={piece.source / EDIT_FPS}
            width={Math.max(4, seconds * pps - 2)}
            pps={pps}
          />
        )}
        {fits ? (
          words.map((w) => (
            <span
              key={w.id}
              className="absolute bottom-0 whitespace-nowrap text-[10px] leading-3 text-ink"
              style={{ left: (w.start - start) * pps + 2 }}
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
  });
}

function PieceWave({
  src,
  from,
  width,
  pps,
}: {
  src: string;
  from: number;
  width: number;
  pps: number;
}) {
  const wave = useWaveform(src);
  if (!wave) return null;
  return (
    <Waveform
      wave={wave}
      width={width}
      height={ROWS.voice - 8}
      pps={pps}
      color="#3dd68c"
      loop={false}
      from={from}
    />
  );
}

function Music({ view, seconds, pps }: { view: CameraCutView; seconds: number; pps: number }) {
  const { music } = view.player.sound;
  const wave = useWaveform(music?.src ? url(view.player.base, music.src) : null);
  if (!music) return <Empty>Sin música. Se prende en «Sonido».</Empty>;
  const width = Math.max(4, seconds * pps - 2);
  return (
    <div
      className="absolute top-1 bottom-1 left-px overflow-hidden rounded-[3px] bg-tally-blue/10 ring-1 ring-tally-blue/35"
      style={{ width }}
    >
      {wave && (
        <Waveform
          wave={wave}
          width={width}
          height={ROWS.music - 8}
          pps={pps}
          color="#5bbcf5"
          gain={Math.max(0.15, music.volume / 0.6)}
          loop
        />
      )}
    </div>
  );
}

/** Adds things where the playhead is, and changes the one that is picked. */
function Tools({
  plan,
  picked,
  word,
  range,
  onPick,
  onChange,
  onRemove,
}: {
  plan: CameraPlanDoc;
  picked: Picked;
  /** The word under the playhead. */
  word: number | null;
  range: Range | null;
  onPick: (picked: Picked) => void;
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc, merge?: string) => void;
  onRemove: () => void;
}) {
  const add = (kind: "label" | "camera" | "effect") => {
    if (word === null) return;
    onChange((p) => {
      // One that is already on that word is picked, not changed.
      const there = { label: p.labels, camera: p.camera, effect: p.effects }[kind];
      if (there?.some((i) => i.at === word)) return p;
      if (kind === "label") return setCameraLabel(p, word, { text: "Tu texto" });
      if (kind === "camera") return setCameraMove(p, word, {});
      return setCameraEffect(p, word, "punch");
    });
    onPick({ kind, at: word });
  };
  return (
    <>
      <span className="mr-1 text-xs text-ink-faint">En el cursor:</span>
      <button type="button" className="studio-secondary h-7 text-xs" onClick={() => add("label")}>
        + Texto
      </button>
      {plan.camera && (
        <button
          type="button"
          className="studio-secondary h-7 text-xs"
          onClick={() => add("camera")}
        >
          + Cámara
        </button>
      )}
      {plan.effects && (
        <button
          type="button"
          className="studio-secondary h-7 text-xs"
          onClick={() => add("effect")}
        >
          + Efecto
        </button>
      )}
      <span className="mx-1 h-5 w-px bg-bezel" />
      <PickedField plan={plan} picked={picked} onChange={onChange} />
      <button
        type="button"
        className="studio-icon"
        onClick={onRemove}
        disabled={!picked && !range}
        title={picked || !range ? "Sacar lo elegido (Supr)" : "Sacar estas palabras (Supr)"}
        aria-label="Sacar lo elegido"
      >
        <Trash size={16} />
      </button>
    </>
  );
}

function PickedField({
  plan,
  picked,
  onChange,
}: {
  plan: CameraPlanDoc;
  picked: Picked;
  onChange: (next: (plan: CameraPlanDoc) => CameraPlanDoc, merge?: string) => void;
}) {
  if (!picked || picked.kind === "cover") return null;
  if (picked.kind === "camera") {
    const move = plan.camera?.find((m) => m.at === picked.at);
    if (!move) return null;
    return (
      <label className="flex items-center gap-2 text-xs text-ink-dim">
        Acercamiento
        <input
          type="range"
          min={100}
          max={200}
          step={5}
          value={Math.round(move.zoom * 100)}
          onChange={(e) => {
            const zoom = Number(e.currentTarget.value) / 100;
            onChange((p) => setCameraMove(p, picked.at, { zoom }), `zoom-${picked.at}`);
          }}
          className="w-28 accent-[var(--color-ink)]"
        />
        <span className="timecode w-10 text-ink">{comma(move.zoom)}×</span>
      </label>
    );
  }
  if (picked.kind === "effect") {
    const effect = plan.effects?.find((e) => e.at === picked.at);
    if (!effect) return null;
    return (
      <select
        aria-label="Qué efecto es"
        value={effect.kind}
        onChange={(e) => {
          const kind = cameraEffectKindSchema.parse(e.currentTarget.value);
          onChange((p) => setCameraEffect(p, picked.at, kind));
        }}
        className="studio-field h-7 w-44 text-xs"
      >
        {cameraEffectKindSchema.options.map((kind) => (
          <option key={kind} value={kind}>
            {CAMERA_EFFECT_LABELS[kind].name}
          </option>
        ))}
      </select>
    );
  }
  const { value, max, set } = textOf(plan, picked);
  if (value == null) return null;
  return (
    <input
      aria-label="Qué dice el texto elegido"
      value={value}
      maxLength={max}
      lang="es"
      onChange={(e) => {
        const text = e.currentTarget.value;
        onChange((p) => set(p, text), `text-${picked.kind}`);
      }}
      className="studio-field h-7 w-56 text-xs"
    />
  );
}

/** What a picked text says, how long it can be and how it is changed. */
function textOf(
  plan: CameraPlanDoc,
  picked: TimelineItem,
): {
  value: string | null | undefined;
  max: number;
  set: (plan: CameraPlanDoc, text: string) => CameraPlanDoc;
} {
  if (picked.kind === "hook") {
    return { value: plan.hook, max: 80, set: (p, text) => setCameraText(p, "hook", text) };
  }
  const { at, kind } = picked;
  if (kind === "sign") {
    const value = plan.signs?.find((s) => s.at === at)?.text;
    return { value, max: CAMERA_SIGN_MAX, set: (p, text) => setSignText(p, at, text) };
  }
  if (kind === "big") {
    const value = plan.big?.find((b) => b.at === at)?.text;
    return { value, max: CAMERA_BIG_MAX, set: (p, text) => setBigText(p, at, text) };
  }
  const value = kind === "label" ? plan.labels?.find((l) => l.at === at)?.text : undefined;
  return { value, max: CAMERA_LABEL_MAX, set: (p, text) => setCameraLabel(p, at, { text }) };
}

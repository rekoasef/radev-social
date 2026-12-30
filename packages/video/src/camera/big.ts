// The big words behind the person (ADR 0037, C7): how big they are, where they go and which frames
// of the recording have to be cut out for them. The cutting itself is the worker's. No I/O.
import type { CameraFace, CameraShot } from "./shots";

type Size = { width: number; height: number };

/** How wide a capital letter is, in parts of the letter's size (a heavy type). */
const LETTER = 0.68;
const NARROW = 0.38;
/** How much of the frame the block fills: across, and down at the most. */
const FILLS = { width: 0.86, height: 0.2 };
/** The biggest a letter gets, in parts of the frame's width. */
const BIGGEST = 0.27;
/** From one line to the next, in parts of the letter's size. */
export const BIG_LINE = 0.95;
/** Above this, the phone's own bar covers it. */
const HIGHEST = 0.07;
/** How much of the last line the head covers, in parts of the letter's size. */
const BEHIND = 0.2;

/** How wide a line of capitals is, in parts of the letter's size, in any of the heavy types. */
export const bigWidth = (text: string) =>
  [...text].reduce((sum, c) => sum + (/[\s.,;:!¡'IÍ1]/i.test(c) ? NARROW : LETTER), 0);

export type BigLayout = {
  lines: string[];
  /** The letters' size and the block's, in pixels of the frame. */
  size: number;
  width: number;
  height: number;
};

/** The words in the lines (up to three) that let the letters be the biggest. */
export function bigLayout(text: string, frame: Size): BigLayout {
  const words = text.trim().split(/\s+/);
  let best: BigLayout | null = null;
  const attempt = (lines: string[]) => {
    const longest = Math.max(...lines.map(bigWidth));
    const size = Math.min(
      (frame.width * FILLS.width) / longest,
      (frame.height * FILLS.height) / (lines.length * BIG_LINE),
      Math.min(frame.width, frame.height) * BIGGEST,
    );
    if (best && size <= best.size * 1.05) return;
    best = { lines, size, width: longest * size, height: lines.length * BIG_LINE * size };
  };
  attempt([words.join(" ")]);
  for (let a = 1; a < words.length; a++) {
    attempt([words.slice(0, a).join(" "), words.slice(a).join(" ")]);
  }
  for (let a = 1; a < words.length - 1; a++) {
    for (let b = a + 1; b < words.length; b++) {
      attempt([words.slice(0, a).join(" "), words.slice(a, b).join(" "), words.slice(b).join(" ")]);
    }
  }
  return best ?? { lines: [text], size: 1, width: 1, height: 1 };
}

/** The top of the block (0 to 1 of the frame) for a head whose top is at `head` (0 to 1). */
export function bigTop(
  layout: Pick<BigLayout, "size" | "height">,
  head: number,
  frame: Size,
): number {
  const top = head * frame.height + layout.size * BEHIND - layout.height;
  return Math.max(HIGHEST, top / frame.height);
}

/** The top of the head as guessed from the face, until the recording is cut out. */
export const headFromFace = (face: CameraFace | null): number =>
  Math.max(0, (face?.y ?? 0.38) - (face?.h ? face.h * 0.85 : 0.12));

/**
 * Under the chin, for a text that goes in front (0 to 1 down): over the face it would cover it. Null
 * without a known face, or if it would fall on the captions (`floor`).
 */
export function underFace(face: CameraFace | null, height: number, floor: number): number | null {
  if (!face?.h) return null;
  const top = face.y + face.h * 0.65;
  return top + height <= floor ? top : null;
}

/**
 * What to show of the recording on each frame from `from` on: runs that follow each other in it
 * (`at`: the frame of the text where the run starts).
 */
export function behindRuns(
  pieces: readonly { from: number; frames: number; source: number }[],
  span: { from: number; frames: number },
): { at: number; source: number; frames: number }[] {
  const until = span.from + span.frames;
  return pieces.flatMap((piece) => {
    const from = Math.max(piece.from, span.from);
    const frames = Math.min(piece.from + piece.frames, until) - from;
    return frames > 0
      ? [{ at: from - span.from, source: piece.source + from - piece.from, frames }]
      : [];
  });
}

/** The size the model works at: its short side 512, both sides multiples of 32. */
export function matteSize(video: Size): Size {
  const scale = 512 / Math.min(video.width, video.height);
  const side = (n: number) => Math.max(32, Math.round((n * scale) / 32) * 32);
  return { width: side(video.width), height: side(video.height) };
}

/** How big the recording is over the frame it fills, in parts of the frame. */
export function fillOf(video: Size, frame: Size): { x: number; y: number } {
  if (video.width <= 0 || video.height <= 0) return { x: 1, y: 1 };
  const scale = Math.max(frame.width / video.width, frame.height / video.height);
  return { x: (video.width * scale) / frame.width, y: (video.height * scale) / frame.height };
}

/** A person's cut out: one byte per point, from 0 (not the person) to 255. */
export type Matte = Size & { alpha: Uint8Array };

/** Rows with less than this of the width are loose hairs or specks. */
const HEAD_WIDTH = 0.04;

/** The first row where the person is (0 to 1 of the frame), or null if there is nobody. */
export function headTop(matte: Matte, fill: { x: number; y: number }): number | null {
  const { width, height, alpha } = matte;
  for (let y = 0; y < height; y++) {
    let points = 0;
    for (let x = 0; x < width; x++) if ((alpha[y * width + x] ?? 0) > 127) points++;
    if (points >= width * HEAD_WIDTH) return Math.max(0, (y / height - 0.5) * fill.y + 0.5);
  }
  return null;
}

/** How much of a block centered across the frame the person covers, from 0 to 1. */
export function hiddenPart(
  matte: Matte,
  fill: { x: number; y: number },
  block: { top: number; width: number; height: number },
): number {
  const { width, height, alpha } = matte;
  const column = (x: number) => ((x - 0.5) / fill.x + 0.5) * width;
  const row = (y: number) => ((y - 0.5) / fill.y + 0.5) * height;
  const [x0, x1] = [column(0.5 - block.width / 2), column(0.5 + block.width / 2)];
  const [y0, y1] = [row(block.top), row(block.top + block.height)];
  let covered = 0;
  let all = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y1); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++) {
      covered += alpha[y * width + x] ?? 0;
      all += 255;
    }
  }
  return all === 0 ? 0 : covered / all;
}

/** More covered than this, it cannot be read («INTELI…ARTI», ADR 0053): it goes in front. */
export const MOST_HIDDEN = 0.2;

/**
 * Where a text goes, from the cut out of its frames: over the head where it is highest (but for a
 * hand up in a few frames: whoever comes closer while the text is there covered it), and
 * `behind: false` if in its worst moments it could not be read. Null: there is nobody.
 */
export function placeBehind(
  layout: Pick<BigLayout, "size" | "width" | "height"> & {
    lines?: readonly (string | { size: number })[];
  },
  mattes: readonly Matte[],
  fill: { x: number; y: number },
  frame: Size,
): { top: number; behind: boolean; hidden: number } | null {
  const heads = mattes
    .map((m) => headTop(m, fill))
    .filter((h) => h !== null)
    .sort((a, b) => a - b);
  const head = heads[Math.floor(heads.length * 0.15)];
  if (head === undefined || heads.length < mattes.length / 2) return null;
  const top = bigTop(layout, head, frame);
  const width = layout.width / frame.width;
  const height = layout.height / frame.height;
  // Line by line: a whole word behind the head is not read, however clear the one above is.
  const sizes = layout.lines?.length
    ? layout.lines.map((l) => (typeof l === "string" ? layout.size : l.size))
    : [1];
  const tall = sizes.reduce((sum, size) => sum + size, 0);
  let down = top;
  const lines = sizes.map((size) => {
    const line = { top: down, width, height: (height * size) / tall };
    down += line.height;
    return line;
  });
  const covered = mattes
    .map((m) => Math.max(...lines.map((line) => hiddenPart(m, fill, line))))
    .sort((a, b) => a - b);
  const hidden = covered[Math.floor((covered.length - 1) * 0.85)] ?? 0;
  return { top, behind: hidden <= MOST_HIDDEN, hidden };
}

/** How close the camera is while a big word is behind: as it was filmed, the most air above. */
export const CAMERA_WIDE = 1;
const CAMERA_WIDE_CUT = 1.06;

/**
 * The camera with room for the big words: it opens when one comes, stays open on the cuts under it
 * (one a bit closer, so the jump does not show) and goes back when it leaves.
 */
export function openShots(
  shots: readonly CameraShot[],
  spans: readonly { from: number; frames: number }[],
): CameraShot[] {
  let result = [...shots];
  for (const { from, frames } of spans) {
    const until = from + frames;
    const inside = result.filter((s) => s.at >= from && s.at < until);
    const back = result.filter((s) => s.at < until).at(-1);
    const cut = inside.some((s) => s.at === from && !s.soft);
    const open: CameraShot[] = [{ at: from, zoom: CAMERA_WIDE, soft: !cut }];
    for (const shot of inside) {
      if (shot.soft || shot.at === from) continue;
      open.push({
        at: shot.at,
        zoom: open.at(-1)?.zoom === CAMERA_WIDE ? CAMERA_WIDE_CUT : CAMERA_WIDE,
        soft: false,
      });
    }
    if (back && !result.some((s) => s.at === until)) {
      open.push({ at: until, zoom: back.zoom, soft: true });
    }
    result = [...result.filter((s) => s.at < from || s.at >= until), ...open].sort(
      (a, b) => a.at - b.at,
    );
  }
  return result;
}

// The free texts of an on-camera video (ADR 0053, D3): what it says, where in the picture, from which
// word to which one, decided by the AI. For what the person asks for or points at («poné acá…»).
// The code only keeps them readable: inside the frame, off the face, the captions and the other
// texts. No I/O.
import { z } from "zod";
import { EDIT_FPS } from "../edits/framing";
import type { Transcript } from "../transcript";
import { bigWidth } from "./big";
import { type CutPiece, wordFrame } from "./cut";
import { letters } from "./letters";
import { type CameraType, faceWidth, typePair } from "./type";

export const CAMERA_LABELS_MAX = 12;
export const CAMERA_LABEL_MAX = 60;

export const cameraLabelSizeSchema = z.enum(["small", "medium", "large"]);
export type CameraLabelSize = z.infer<typeof cameraLabelSizeSchema>;
export const CAMERA_LABEL_SIZES: Record<CameraLabelSize, { name: string; size: number }> = {
  small: { name: "Chico", size: 50 },
  medium: { name: "Mediano", size: 72 },
  large: { name: "Grande", size: 108 },
};

export const cameraLabelSchema = z.object({
  /** The word where it comes in. */
  at: z.number().int().min(0),
  /** The word it stays until, included; null: the time it takes to read it. */
  until: z.number().int().min(0).nullable(),
  text: z.string().trim().min(1).max(CAMERA_LABEL_MAX),
  /** Its center, from 0 to 1 of the recording: where the person points, or a free place. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  size: cameraLabelSizeSchema,
  /** For the operator. */
  why: z.string().trim().max(240),
});
export type CameraLabel = z.infer<typeof cameraLabelSchema>;

type Size = { width: number; height: number };
/** In parts of the frame. */
export type Box = { left: number; right: number; top: number; bottom: number };

/** On screen less than this nobody reads it, and more than this it is furniture (seconds). */
const LEAST = 1.2;
const MOST = 8;

/** From when to when it is on screen, or null if its word went out. */
export function labelSpan(
  label: Pick<CameraLabel, "at" | "until" | "text">,
  transcript: Transcript,
  pieces: readonly CutPiece[],
): { from: number; frames: number } | null {
  const from = wordFrame(transcript, pieces, label.at, "start");
  if (from === null) return null;
  const talk = pieces.reduce((last, p) => Math.max(last, p.from + p.frames), 0);
  const last = label.until === null ? null : wordFrame(transcript, pieces, label.until, "end");
  const read = 0.8 + 0.35 * label.text.split(/\s+/).length;
  const wanted = last === null ? read : (last - from) / EDIT_FPS + 0.3;
  const frames = Math.round(Math.min(MOST, Math.max(LEAST, wanted)) * EDIT_FPS);
  const shown = Math.min(frames, talk - from);
  return shown < EDIT_FPS / 2 ? null : { from, frames: shown };
}

const LINE = 1.12;
/** The widest it gets, in parts of the frame, and narrower, in more lines, if there is no room. */
export const LABEL_WIDTHS = [0.62, 0.45, 0.32] as const;

/** Its lines and how big it is, in pixels of the frame (`Label` draws with these). */
export function labelBlock(
  label: Pick<CameraLabel, "text" | "size">,
  type: CameraType,
  frame: Size,
  widest: number = LABEL_WIDTHS[0],
): Size & { lines: string[]; size: number } {
  const unit = Math.min(frame.width, frame.height) / 1080;
  const pair = typePair(type);
  const wide = (text: string) => (pair ? faceWidth(text, pair.title) : bigWidth(text));
  const most = frame.width * widest;
  let size = CAMERA_LABEL_SIZES[label.size].size * unit;
  const words = label.text.split(/\s+/);
  // A long word makes it smaller: it is never cut.
  size = Math.min(size, (frame.width * LABEL_WIDTHS[0]) / Math.max(...words.map(wide)));
  const lines: string[] = [];
  for (const word of words) {
    const joined = lines.length > 0 ? `${lines.at(-1)} ${word}` : word;
    if (lines.length > 0 && wide(joined) * size <= most) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  const width = Math.max(...lines.map(wide)) * size;
  return { lines, size, width, height: lines.length * size * LINE };
}
export const LABEL_LINE = LINE;

/** What the app that shows the video puts over it: the edges are not ours. */
const EDGE = { x: 0.05, top: 0.07, bottom: 0.88 };
const AIR = 0.012;

const touch = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Whether a block with its center there touches nothing. */
export function isFree(at: { x: number; y: number }, block: Size, busy: readonly Box[]): boolean {
  const [w, h] = [block.width / 2 + AIR, block.height / 2 + AIR];
  const box = { left: at.x - w, right: at.x + w, top: at.y - h, bottom: at.y + h };
  return !busy.some((b) => touch(box, b));
}

/**
 * The center closest to `wanted` where the block is inside the frame and touches nothing in `busy`;
 * if there is none, the closest inside the frame.
 */
export function placeLabel(
  wanted: { x: number; y: number },
  block: Size,
  busy: readonly Box[],
): { x: number; y: number } {
  const [w, h] = [block.width / 2, block.height / 2];
  const inside = (x: number, y: number) => ({
    x: Math.min(1 - EDGE.x - w, Math.max(EDGE.x + w, x)),
    y: Math.min(EDGE.bottom - h, Math.max(EDGE.top + h, y)),
  });
  const free = (at: { x: number; y: number }) => isFree(at, block, busy);
  const first = inside(wanted.x, wanted.y);
  if (free(first)) return first;
  let best: { x: number; y: number; far: number } | null = null;
  for (let y = 0; y <= 1; y += 0.02) {
    for (let x = 0; x <= 1; x += 0.02) {
      const at = inside(x, y);
      const far = Math.hypot(at.x - first.x, at.y - first.y);
      if ((!best || far < best.far) && free(at)) best = { ...at, far };
    }
  }
  return best ? { x: best.x, y: best.y } : first;
}

/**
 * The captions without the words that a big text is already saying: read twice, one over the other,
 * they are only noise. The word stays in the list (`hidden`): the sound is worked out from it.
 */
export function hideSaid<W extends { word: string; start: number }>(
  words: readonly W[],
  texts: readonly { text: string; from: number; frames: number }[],
): (W & { hidden?: boolean })[] {
  const hidden = new Set<number>();
  for (const { text, from, frames } of texts) {
    const said = text.split(/\s+/).map(letters).filter(Boolean);
    if (said.length === 0) continue;
    for (const [i, word] of words.entries()) {
      const at = word.start * EDIT_FPS;
      if (at < from - 2 || at >= from + frames) continue;
      if (said.every((s, n) => letters(words[i + n]?.word ?? "") === s)) {
        for (let n = 0; n < said.length; n++) hidden.add(i + n);
        break;
      }
    }
  }
  return words.map((w, i) => (hidden.has(i) ? { ...w, hidden: true } : w));
}

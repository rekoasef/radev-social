// The circle drawn by hand on an on-camera video (ADR 0037, C6c): something seen in a filler take,
// circled while it is said. It stays still on the take (no tracking: only steady takes or photos),
// so it lives in the take's own coordinates (0 to 1) and is placed on the frame as the take is
// framed. No I/O.
import { z } from "zod";
import type { EditFraming } from "../edits/framing";

/** What is circled, in the take: its center and size, from 0 to 1 of the take's picture. */
export const markBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});
export type MarkBox = z.infer<typeof markBoxSchema>;

/** The size of a box marked by hand when there was none. */
export const DEFAULT_MARK_SIZE = { w: 0.22, h: 0.16 } as const;

type Size = { width: number; height: number };

/** How a take sits on the frame: its scale and where its top left corner goes. */
function placement(media: Size, frame: Size, framing: EditFraming, x: number) {
  const scale =
    framing === "cover"
      ? Math.max(frame.width / media.width, frame.height / media.height)
      : Math.min(frame.width / media.width, frame.height / media.height);
  const free = { x: frame.width - media.width * scale, y: frame.height - media.height * scale };
  // `object-position: x% 50%` in a fill; centered when it is whole.
  return { scale, left: framing === "cover" ? free.x * x : free.x / 2, top: free.y / 2 };
}

/** A box of the take on the frame: its corners from 0 to 1 of the frame, or null without a size. */
export function markInFrame(
  box: MarkBox,
  media: Size,
  frame: Size,
  framing: EditFraming,
  x: number,
): [number, number, number, number] | null {
  if (media.width <= 0 || media.height <= 0) return null;
  const { scale, left, top } = placement(media, frame, framing, x);
  const at = (u: number, v: number) => [
    (left + u * media.width * scale) / frame.width,
    (top + v * media.height * scale) / frame.height,
  ];
  const [x0, y0] = at(box.x - box.w / 2, box.y - box.h / 2) as [number, number];
  const [x1, y1] = at(box.x + box.w / 2, box.y + box.h / 2) as [number, number];
  return [x0, y0, x1, y1];
}

/** The other way: a point of the frame (0 to 1), touched by the operator, in the take. */
export function pointInTake(
  point: { x: number; y: number },
  media: Size,
  frame: Size,
  framing: EditFraming,
  x: number,
): { x: number; y: number } {
  if (media.width <= 0 || media.height <= 0) return { x: 0.5, y: 0.5 };
  const { scale, left, top } = placement(media, frame, framing, x);
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return {
    x: clamp((point.x * frame.width - left) / (media.width * scale)),
    y: clamp((point.y * frame.height - top) / (media.height * scale)),
  };
}

/** How much a take has grown by a frame of it: it drifts in slowly, 6 % along the whole take. */
export const coverDrift = (frame: number, frames: number) =>
  1 + 0.06 * (frame / Math.max(1, frames));

/** A point of the frame as it was before the take grew (the drift scales from the middle). */
export const undrift = (point: { x: number; y: number }, drift: number) => ({
  x: 0.5 + (point.x - 0.5) / drift,
  y: 0.5 + (point.y - 0.5) / drift,
});

/** What the AI answers when asked where the thing to circle is. */
export const markAnswerSchema = z.object({
  found: z.boolean(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});
export type MarkAnswer = z.infer<typeof markAnswerSchema>;

/** The box of an answer, or null: not found, or a box too small or too big to circle. */
export function markBoxOf(answer: MarkAnswer): MarkBox | null {
  if (!answer.found) return null;
  const { x, y, w, h } = answer;
  if (w < 0.02 || h < 0.02 || w * h > 0.5) return null;
  return { x, y, w, h };
}

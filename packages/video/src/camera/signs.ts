// Where a sign goes (ADR 0037): up, as always, if it does not touch the head of whoever talks; if
// not, below the chin, over the captions. Decided once per sign, so that it does not jump. No I/O.
import type { EditFormat } from "@radev/core";
import { EDIT_SIZE } from "../edits/framing";
import { CAPTION_FONT_SIZE, type EditCaptions } from "../edits/voice";
import { bigWidth } from "./big";
import { signParts } from "./plan";
import { type CameraFace, type CameraShot, cameraMove, zoomAt } from "./shots";
import { SPLIT, splitMove, splitZoom } from "./split";
import { HEAD } from "./style";
import { type CameraType, faceWidth, signText, typePair } from "./type";

/** The sign's letter and what is around it, on a short side of 1080 (`Sign` draws with these). */
export const SIGN = { size: 76, line: 1.1, above: 14, below: 18, widest: 0.92 } as const;
/** Its usual place, from 0 to 1 down the frame. */
export const SIGN_TOP = 0.14;
/** The air it leaves to the head and to the captions. */
const AIR = 30;
/** With the captions up or in the middle, the low place does not depend on them. */
const LOWEST = 0.72;
/** The paddings at the sides of the number and of the label, all together. */
const SIDES = 170;
/** The sign's capitals are a bit narrower than `bigWidth` counts (measured on a render). */
const NARROWER = 0.9;

export type HeadBox = { left: number; right: number; top: number; bottom: number };
type Span = { from: number; frames: number };

export type SignScene = {
  format: EditFormat;
  shots: readonly CameraShot[];
  covers: readonly (Span & { split: boolean })[];
  /** The face on a frame of the video; null: there is no camera on a face there. */
  faceAt(frame: number): CameraFace | null;
  /** Whether the operator marked that face; if not, where it is is only a guess. */
  markedAt(frame: number): boolean;
  captions: EditCaptions;
  /** The types of the texts. */
  type: CameraType;
};

/** How big a sign is, in pixels of the frame: a guess of its width, on the wide side. */
function signSize(text: string, type: CameraType, frame: { width: number }, unit: number) {
  const { number, label } = signParts(text);
  const pair = typePair(type);
  if (pair) {
    const { title, second } = signText(label, type);
    const most = frame.width * SIGN.widest - SIDES * unit;
    const parts = [
      {
        width: faceWidth(`${number ?? ""}${title}`, pair.title),
        face: pair.title,
        size: pair.sign.title,
      },
      ...(second
        ? [{ width: faceWidth(second, pair.second), face: pair.second, size: pair.sign.second }]
        : []),
    ].map(({ width, face, size }) => ({
      width: width * size * unit,
      line: face.line * size * unit,
    }));
    return {
      width: Math.min(most, Math.max(...parts.map((p) => p.width))) + SIDES * unit,
      height:
        (SIGN.above + SIGN.below) * unit +
        parts.reduce((sum, p) => sum + Math.max(1, Math.ceil(p.width / most)) * p.line, 0),
    };
  }
  const letters = (bigWidth(number ?? "") + bigWidth(label)) * NARROWER * SIGN.size * unit;
  const most = frame.width * SIGN.widest;
  const lines = Math.max(1, Math.ceil(letters / Math.max(1, most - SIDES * unit)));
  return {
    width: Math.min(most, letters + SIDES * unit),
    height: (SIGN.above + SIGN.below + lines * SIGN.line * SIGN.size) * unit,
  };
}

/** Where the head is on a frame, with the camera as it is there; null if it is not seen. */
export function headAt(
  scene: Pick<SignScene, "format" | "shots" | "covers" | "faceAt">,
  at: number,
  unit: number,
): HeadBox | null {
  const { width, height } = EDIT_SIZE[scene.format];
  const face = scene.faceAt(at);
  const cover = scene.covers.find((c) => at >= c.from && at < c.from + c.frames);
  if (!face || (cover && !cover.split)) return null;
  const zoom = Math.max(1, zoomAt(scene.shots, at, 1));
  const part = cover ? SPLIT[scene.format].person : { x: 0, y: 0, width: 1, height: 1 };
  const close = cover ? splitZoom(zoom) : zoom;
  const move = cover
    ? splitMove(face, close, { width, height }, part)
    : cameraMove(scene.shots, at, face, close, { width, height });
  const x = part.x * width + face.x * width * close + move.x;
  const y = part.y * height + face.y * height * close + move.y;
  const half = HEAD * unit * close;
  return { left: x - half, right: x + half, top: y - half, bottom: y + half };
}

/** How far down it can go without touching the head while a text is up there; null: nobody is seen. */
export function roomAbove(
  span: Span,
  scene: Pick<SignScene, "format" | "shots" | "covers" | "faceAt">,
): number | null {
  const frame = EDIT_SIZE[scene.format];
  const unit = Math.min(frame.width, frame.height) / 1080;
  let room: number | null = null;
  for (let at = span.from; at < span.from + span.frames; at++) {
    const head = headAt(scene, at, unit);
    if (head) room = Math.min(room ?? Infinity, (head.top - AIR * unit) / frame.height);
  }
  return room;
}

/** The top of a sign, from 0 to 1 of the frame. */
export function signTop(sign: Span & { text: string }, scene: SignScene): number {
  const frame = EDIT_SIZE[scene.format];
  const unit = Math.min(frame.width, frame.height) / 1080;
  const size = signSize(sign.text, scene.type, frame, unit);
  const heads: HeadBox[] = [];
  let guessed = false;
  for (let at = sign.from; at < sign.from + sign.frames; at++) {
    const head = headAt(scene, at, unit);
    if (!head) continue;
    heads.push(head);
    if (!scene.markedAt(at)) guessed = true;
  }
  if (heads.length === 0) return SIGN_TOP;

  const { captions } = scene;
  // The strong word's box is taller than the rest.
  const line = captions.show ? CAPTION_FONT_SIZE[captions.size] * unit : 0;
  const floor =
    captions.show && captions.y > 0.5 ? captions.y * frame.height - line : LOWEST * frame.height;
  const low = (floor - AIR * unit - size.height) / frame.height;
  if (guessed) return low;

  /** How much of the head it covers, at the worst moment, in pixels down. */
  const covers = (top: number) =>
    Math.max(
      ...heads.map((head) =>
        head.left - AIR * unit >= size.width
          ? 0
          : Math.max(
              0,
              Math.min(head.bottom, top * frame.height + size.height + AIR * unit) -
                Math.max(head.top, top * frame.height - AIR * unit),
            ),
      ),
    );
  // Very close, or with the face low in the frame, the low place can be worse.
  return covers(SIGN_TOP) <= covers(low) ? SIGN_TOP : low;
}

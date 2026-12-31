// «Antes y después» of an on-camera video: a second MP4 with the recording as it was filmed next to
// the finished cut, on the same instant, and the whole recording under them with what was taken out.
// The operator asks for it when exporting. The times are measured by the code, never written. No I/O.
import { EDIT_FPS } from "../edits/framing";
import type { EditTranscriptDoc } from "../transcript";
import type { BeforeAfter } from "./before-after-doc";
import { type CameraVideoProps, cameraVideoFrames } from "./props";
import { recordingParts } from "./recordings";
import { type CameraType, faceWidth, type TypeFace } from "./type";

/** A piece of the cut: `at`, its frame of the video; `place`, its frame of all that was recorded. */
export type BeforeAfterPiece = {
  at: number;
  frames: number;
  src: string;
  source: number;
  place: number;
};

export type BeforeAfterProps = BeforeAfter & {
  /** The finished video, with its sound. */
  after: string;
  frames: number;
  pieces: BeforeAfterPiece[];
  /** Frames of everything that was recorded. */
  recorded: number;
  accent: string | null;
  font: CameraVideoProps["font"];
  type: CameraType;
};

/** `props`: what the finished video was drawn with; `after`: its file, inside the edit's folder. */
export function beforeAfterProps(
  texts: BeforeAfter,
  props: CameraVideoProps,
  transcript: EditTranscriptDoc,
  after: string,
): BeforeAfterProps {
  const parts = recordingParts(transcript);
  // One recording after the other, without the space the joined transcript leaves between them.
  const starts = parts.map((_, i) =>
    parts.slice(0, i).reduce((sum, part) => sum + Math.round(part.seconds * EDIT_FPS), 0),
  );
  return {
    ...texts,
    after,
    frames: cameraVideoFrames(props),
    pieces: props.pieces.map((piece) => ({
      at: piece.from,
      frames: piece.frames,
      src: props.people[piece.person]?.src ?? "",
      source: piece.source,
      place: (starts[piece.person] ?? 0) + piece.source,
    })),
    recorded: parts.reduce((sum, part) => sum + Math.round(part.seconds * EDIT_FPS), 0),
    accent: props.accent,
    font: props.font,
    type: props.type,
  };
}

/** How long the mark takes to run over what was taken out. */
const JUMP = 9;

/** Where the video is in all that was recorded; on a cut it runs there, so the jump is seen. */
export function recordedAt(pieces: readonly BeforeAfterPiece[], frame: number): number {
  const index = pieces.findLastIndex((p) => p.at <= frame);
  const piece = pieces[Math.max(0, index)];
  if (!piece) return 0;
  const into = Math.min(piece.frames, Math.max(0, frame - piece.at));
  const here = piece.place + into;
  const last = pieces[index - 1];
  if (!last || into >= JUMP) return here;
  const part = into / JUMP;
  const eased = part * part * (3 - 2 * part);
  const left = last.place + last.frames;
  return left + (here - left) * eased;
}

/** «80 s», or «2:35» when it is long. */
export function spokenTime(frames: number): { value: string; unit: string } {
  const seconds = Math.round(frames / EDIT_FPS);
  if (seconds < 100) return { value: `${seconds} s`, unit: "" };
  const rest = String(seconds % 60).padStart(2, "0");
  return { value: `${Math.floor(seconds / 60)}:${rest}`, unit: "minutos " };
}

/** The size of a line so that it fits in `width`, up to `most`. */
export const fitLine = (text: string, face: TypeFace, width: number, most: number): number =>
  Math.min(most, Math.floor(width / Math.max(0.1, faceWidth(text, face))));

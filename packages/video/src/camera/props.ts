import type { EditFormat } from "@radev/core";
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import { proxyPath } from "../edits/prepare";
import type { EditPropsAsset } from "../edits/props";
import type { EditCaptions } from "../edits/voice";
import type { EditFont } from "../render/edit-text";
import type { Transcript } from "../transcript";
import { cutCovers, cutPieces } from "./cut";
import { type CameraCaptionWord, cameraCaptionsOf, cameraCaptionWords } from "./edit";
import type { CameraPlanDoc } from "./plan";
import {
  type CameraFace,
  type CameraShot,
  type CoverEnter,
  cameraShots,
  coverEntrances,
  DEFAULT_FACE,
  faceInFrame,
} from "./shots";

// What the on-camera composition gets (ADR 0037, C2). Like `editVideoProps`: the panel's player and
// the render build it the same way, only with other copies of the files.

export type CameraVideoProps = {
  format: EditFormat;
  /**
   * `face`: where the face is in the frame (0 to 1), for the camera to move in on it; null when the
   * recording does not fill the frame (then it does not move).
   */
  person: { src: string; framing: EditFraming; face: CameraFace | null };
  /** How close the camera is on the person, from each frame on (C4a). */
  shots: CameraShot[];
  pieces: { from: number; frames: number; source: number }[];
  covers: {
    kind: "video" | "photo";
    src: string;
    from: number;
    frames: number;
    /** The frame of the take where it starts. */
    source: number;
    framing: EditFraming;
    /** Where it is cropped, from 0 to 1 across. */
    x: number;
    enter: CoverEnter;
  }[];
  /** The words as the captions show them, in seconds of the video (C3). */
  captions: { settings: EditCaptions; words: CameraCaptionWord[] };
  /** The brand's accent (`#rrggbb`) and heading type; null: yellow and Hanken Grotesk. */
  accent: string | null;
  font: EditFont;
  /** Empty in the render (`staticFile`); in the panel, the URL of the edit's folder with `/`. */
  base: string;
};

const FOCUS_X = { left: 0.15, center: 0.5, right: 0.85, sides: 0.5 } as const;

export type CameraVideoPropsInput = {
  edit: { id: string; format: EditFormat };
  plan: Pick<
    CameraPlanDoc,
    "pieces" | "covers" | "assetId" | "spelling" | "strong" | "captions" | "face"
  >;
  transcript: Transcript;
  brand: { accent: string | null; font: EditFont };
  assets: readonly (EditPropsAsset & { id: string })[];
  copies: "editor" | "render";
  base: string;
};

/** The player's props, or null if the recording of the cut is not there. */
export function cameraVideoProps(input: CameraVideoPropsInput): CameraVideoProps | null {
  const { edit, plan, transcript } = input;
  const usable = input.assets.filter((a) => a.preparedFile && a.preparedAt && !a.problem);
  const person = usable.find((a) => a.id === plan.assetId);
  if (!person) return null;
  const src = (asset: EditPropsAsset) =>
    asset.kind === "video" && input.copies === "editor"
      ? proxyPath(asset.ref)
      : (asset.preparedFile ?? "").replace(`edits/${edit.id}/`, "");

  const pieces = cutPieces(transcript, plan.pieces);
  const clips = usable
    .filter((a) => a !== person && (a.kind === "video" || a.kind === "photo"))
    .map((a) => ({ ref: a.ref, seconds: a.kind === "video" ? a.seconds : null }));
  const placed = cutCovers(plan, transcript, pieces, clips).filter((c) => c.frames > 0);
  const entrances = coverEntrances(placed);
  const covers = placed.flatMap((placed, i) => {
    const asset = usable.find((a) => a.ref === placed.asset);
    const focus = plan.covers[placed.index]?.focus ?? "center";
    if (!asset) return [];
    return [
      {
        kind: asset.kind === "photo" ? ("photo" as const) : ("video" as const),
        src: src(asset),
        from: placed.from,
        frames: placed.frames,
        source: Math.round(placed.clipFrom * EDIT_FPS),
        // Two things, one on each side: cropping to the middle would lose both.
        framing:
          focus === "sides"
            ? ("fit" as const)
            : editFraming(edit.format, asset.width ?? 0, asset.height ?? 0),
        x: FOCUS_X[focus],
        enter: entrances[i] ?? ("whip" as const),
      },
    ];
  });
  const framing = editFraming(edit.format, person.width ?? 0, person.height ?? 0);
  const face =
    framing === "cover"
      ? faceInFrame(
          plan.face ?? DEFAULT_FACE,
          { width: person.width ?? 0, height: person.height ?? 0 },
          EDIT_SIZE[edit.format],
        )
      : null;
  return {
    format: edit.format,
    person: { src: src(person), framing, face },
    shots: face ? cameraShots(plan, transcript, pieces, covers) : [],
    pieces: pieces.map(({ from, frames, source }) => ({ from, frames, source })),
    covers,
    captions: {
      settings: cameraCaptionsOf(plan, edit.format),
      words: cameraCaptionWords(plan, transcript, pieces),
    },
    accent: input.brand.accent,
    font: input.brand.font,
    base: input.base,
  };
}
export type { EditFont } from "../render/edit-text";

import type { EditFormat } from "@radev/core";
import { EDIT_FPS, type EditFraming, editFraming } from "../edits/framing";
import { proxyPath } from "../edits/prepare";
import type { EditPropsAsset } from "../edits/props";
import type { EditCaptions } from "../edits/voice";
import type { EditFont } from "../render/edit-text";
import type { Transcript } from "../transcript";
import { cutCovers, cutPieces } from "./cut";
import { type CameraCaptionWord, cameraCaptionsOf, cameraCaptionWords } from "./edit";
import type { CameraPlanDoc } from "./plan";

// What the on-camera composition gets (ADR 0037, C2). Like `editVideoProps`: the panel's player and
// the render build it the same way, only with other copies of the files.

export type CameraVideoProps = {
  format: EditFormat;
  person: { src: string; framing: EditFraming };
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
  plan: Pick<CameraPlanDoc, "pieces" | "covers" | "assetId" | "spelling" | "strong" | "captions">;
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
  const covers = cutCovers(plan, transcript, pieces, clips).flatMap((placed) => {
    const asset = usable.find((a) => a.ref === placed.asset);
    const focus = plan.covers[placed.index]?.focus ?? "center";
    if (!asset || placed.frames <= 0) return [];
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
      },
    ];
  });
  return {
    format: edit.format,
    person: {
      src: src(person),
      framing: editFraming(edit.format, person.width ?? 0, person.height ?? 0),
    },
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

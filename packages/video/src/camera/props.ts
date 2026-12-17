import type { EditFormat } from "@radev/core";
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import { proxyPath } from "../edits/prepare";
import type { EditPropsAsset } from "../edits/props";
import type { EditCaptions } from "../edits/voice";
import type { EditFont } from "../render/edit-text";
import type { Transcript } from "../transcript";
import { cutCovers, cutPieces, wordFrame } from "./cut";
import { type CameraCaptionWord, cameraCaptionsOf, cameraCaptionWords } from "./edit";
import { CAMERA_TAKES_VOLUME, type CameraSoundMake, cameraSoundMake, cameraSoundOf } from "./mix";
import { type CameraPlanDoc, keptWord } from "./plan";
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
  person: {
    src: string;
    framing: EditFraming;
    face: CameraFace | null;
    /**
     * The voice cleaned for the export (`CAMERA_VOICE_FILE`), on the recording's timeline, instead
     * of the recording's own sound; null in the panel.
     */
    voice: string | null;
  };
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
  /** The big text at the start (C4b). */
  hook: { text: string; frames: number } | null;
  /** The signs when the talk counts things, from the word where each point starts. */
  signs: { text: string; from: number; frames: number }[];
  /**
   * The list of steps (C6a): it comes in with the first one named and leaves a while after the
   * last; `at`, the frame of the video where each one is named.
   */
  steps: { from: number; frames: number; items: { text: string; at: number }[] } | null;
  /**
   * The end card, after the talk: the phrase and the logo (the edit's, or else the brand's; a
   * path inside the folder, or a URL starting with `/`).
   */
  closing: { from: number; frames: number; text: string; logo: string | null } | null;
  /**
   * The sound besides the voice (C4c). `make`: what the code makes, for the panel (in the browser)
   * and the worker (a file) to make it the same. `music`: null without music; `src` null while the
   * code's is not made yet. `effects`: the file once made. `takes`: the takes' own sound (0: none).
   */
  sound: {
    make: CameraSoundMake;
    music: { src: string | null; volume: number; uploaded: boolean } | null;
    effects: string | null;
    takes: number;
  };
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
    | "pieces"
    | "covers"
    | "assetId"
    | "spelling"
    | "strong"
    | "captions"
    | "face"
    | "hook"
    | "signs"
    | "steps"
    | "closing"
    | "sound"
  >;
  transcript: Transcript;
  brand: { accent: string | null; font: EditFont };
  /** The brand's logo if the edit did not upload one: URL in the panel, path in the folder in the render. */
  brandLogo: string | null;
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
  const logo = usable.find((a) => a.kind === "logo");
  const framing = editFraming(edit.format, person.width ?? 0, person.height ?? 0);
  const face =
    framing === "cover"
      ? faceInFrame(
          plan.face ?? DEFAULT_FACE,
          { width: person.width ?? 0, height: person.height ?? 0 },
          EDIT_SIZE[edit.format],
        )
      : null;
  const texts = cameraTexts(
    plan,
    transcript,
    pieces,
    logo?.preparedFile ? src(logo) : input.brandLogo,
  );
  const words = cameraCaptionWords(plan, transcript, pieces);
  const sound = cameraSoundOf(plan);
  const uploaded = usable.find((a) => a.kind === "music");
  const make = cameraSoundMake({
    plan,
    transcript,
    pieces,
    covers,
    signs: texts.signs,
    steps: texts.steps,
    closing: texts.closing,
    strong: words.filter((w) => w.strong).map((w) => w.start),
    frames: pieces.reduce((sum, p) => sum + p.frames, 0) + (texts.closing?.frames ?? 0),
    uploaded: uploaded !== undefined,
  });
  return {
    format: edit.format,
    person: { src: src(person), framing, face, voice: null },
    shots: face ? cameraShots(plan, transcript, pieces, covers) : [],
    ...texts,
    pieces: pieces.map(({ from, frames, source }) => ({ from, frames, source })),
    covers,
    sound: {
      make,
      music: sound.music
        ? {
            src: uploaded ? src(uploaded) : null,
            volume: sound.volume,
            uploaded: uploaded !== undefined,
          }
        : null,
      effects: null,
      takes: sound.takes ? CAMERA_TAKES_VOLUME : 0,
    },
    captions: {
      settings: cameraCaptionsOf(plan, edit.format),
      words,
    },
    accent: input.brand.accent,
    font: input.brand.font,
    base: input.base,
  };
}
export type { EditFont } from "../render/edit-text";

/** How long the big text at the start, a sign and the end card last, in seconds (as in C0). */
export const CAMERA_HOOK_SECONDS = 2.4;
export const CAMERA_SIGN_SECONDS = 2.3;
export const CAMERA_CLOSING_SECONDS = 2.7;
/** How long the list of steps stays after the last one is named. */
export const CAMERA_STEPS_HOLD_SECONDS = 2;

/** Where some words are said, on the timeline of the cut, in order; those that went out, not. */
function placedAt<T extends { at: number }>(
  items: readonly T[],
  plan: Pick<CameraPlanDoc, "pieces">,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
): (T & { from: number })[] {
  return items
    .filter((item) => keptWord(plan, item.at))
    .flatMap((item) => {
      const from = wordFrame(transcript, pieces, item.at, "start");
      return from === null ? [] : [{ ...item, from }];
    })
    .sort((a, b) => a.from - b.from);
}

/**
 * The texts over the video, on the timeline of the cut. The steps and the signs go in the same
 * place: while the list is on screen there are no signs, a sign before it leaves when it comes, and
 * so does the big text at the start.
 */
function cameraTexts(
  plan: Pick<CameraPlanDoc, "pieces" | "hook" | "signs" | "steps" | "closing">,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  logo: string | null,
): Pick<CameraVideoProps, "hook" | "signs" | "steps" | "closing"> {
  const talk = pieces.reduce((sum, piece) => sum + piece.frames, 0);
  const named = placedAt(plan.steps ?? [], plan, transcript, pieces);
  const firstStep = named[0]?.from ?? talk;
  const lastStep = named.at(-1)?.from ?? talk;
  const stepsUntil = Math.min(talk, lastStep + Math.round(CAMERA_STEPS_HOLD_SECONDS * EDIT_FPS));
  const steps =
    named.length > 0 && stepsUntil > firstStep
      ? {
          from: firstStep,
          frames: stepsUntil - firstStep,
          items: named.map((step) => ({ text: step.text, at: step.from })),
        }
      : null;
  const placed = placedAt(plan.signs ?? [], plan, transcript, pieces)
    .filter((sign) => !steps || sign.from < steps.from || sign.from >= stepsUntil)
    .map(({ text, from }) => ({ text, from }));
  const signs = placed
    .map((sign, i) => {
      // A sign leaves before the next one or the steps come, and before the talk ends.
      const list = sign.from < firstStep ? firstStep : talk;
      const until = Math.min(placed[i + 1]?.from ?? talk, list, talk);
      return {
        ...sign,
        frames: Math.min(Math.round(CAMERA_SIGN_SECONDS * EDIT_FPS), until - sign.from),
      };
    })
    .filter((sign) => sign.frames >= EDIT_FPS / 2);
  const hookFrames = Math.min(talk, firstStep, Math.round(CAMERA_HOOK_SECONDS * EDIT_FPS));
  return {
    hook: plan.hook && hookFrames >= EDIT_FPS / 2 ? { text: plan.hook, frames: hookFrames } : null,
    signs,
    steps,
    closing: plan.closing
      ? {
          from: talk,
          frames: Math.round(CAMERA_CLOSING_SECONDS * EDIT_FPS),
          text: plan.closing,
          logo,
        }
      : null,
  };
}

/** How long the video is: the talk and, after it, the end card. */
export const cameraVideoFrames = (props: Pick<CameraVideoProps, "pieces" | "closing">) =>
  props.pieces.reduce((sum, piece) => sum + piece.frames, 0) + (props.closing?.frames ?? 0);

/** The props with the files of the sound: the code's (the panel's or the worker's) and the clean voice. */
export function withCameraSound(
  props: CameraVideoProps,
  files: { music: string | null; effects: string | null; voice?: string | null },
): CameraVideoProps {
  const { music } = props.sound;
  return {
    ...props,
    person: { ...props.person, voice: files.voice ?? props.person.voice },
    sound: {
      ...props.sound,
      music: music && !music.uploaded ? { ...music, src: files.music } : music,
      effects: props.sound.make.effects ? files.effects : null,
    },
  };
}

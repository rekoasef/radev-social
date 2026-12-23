import type { EditFormat } from "@radev/core";
import { type ColorSettings, isNaturalColor } from "../color";
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import { proxyPath } from "../edits/prepare";
import type { EditPropsAsset } from "../edits/props";
import type { EditCaptions } from "../edits/voice";
import type { EditFont } from "../render/edit-text";
import type { Transcript } from "../transcript";
import { bigLayout, bigTop, fillOf, headFromFace, openShots } from "./big";
import { cutCovers, cutPieces, wordFrame } from "./cut";
import { type CameraCaptionWord, cameraCaptionsOf, cameraCaptionWords } from "./edit";
import { markInFrame } from "./mark";
import { CAMERA_TAKES_VOLUME, type CameraSoundMake, cameraSoundMake, cameraSoundOf } from "./mix";
import {
  CAMERA_HOOK_SECONDS,
  CAMERA_SIGN_SECONDS,
  type CameraCardPhoto,
  type CameraPlanDoc,
  keptWord,
} from "./plan";
import {
  type CameraFace,
  type CameraShot,
  type CoverEnter,
  cameraShots,
  coverEntrances,
  DEFAULT_FACE,
  faceInFrame,
} from "./shots";
import { CAMERA_LOGO_SECONDS, type CameraStyle, logoSide } from "./style";

// What the on-camera composition gets (ADR 0037, C2). Like `editVideoProps`: the panel's player and
// the render build it the same way, only with other copies of the files.

export type CameraVideoProps = {
  format: EditFormat;
  style: CameraStyle;
  /** The footage's color (K1); null: as it was filmed. */
  color: ColorSettings | null;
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
    /** How big the recording is over the frame, for the cut out person to fall on itself (C7). */
    fill: { x: number; y: number };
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
    /** Split screen (C8): only on its part, with the person on the other. */
    split: boolean;
    /** The take's picture size, to turn a point touched on the player into the take (C6c). */
    size: { width: number; height: number };
    /**
     * The circle on it (C6c): from which frame of the take, and the corners of what it circles, from
     * 0 to 1 of the frame before the take drifts in.
     */
    mark: { at: number; box: [number, number, number, number] } | null;
  }[];
  /** The big text at the start (C4b). */
  hook: { text: string; frames: number } | null;
  /**
   * The big words behind the person, and the text at the start if it goes with them (C7).
   */
  behind: CameraBehind[];
  /** The logo beside the face for a moment (C9), on the side with more room. */
  sideLogo: { src: string; from: number; frames: number; side: "left" | "right" } | null;
  /** The signs when the talk counts things, from the word where each point starts. */
  signs: { text: string; from: number; frames: number }[];
  /**
   * The list of steps (C6a): it comes in with the first one named and leaves a while after the
   * last; `at`, the frame of the video where each one is named.
   */
  steps: { from: number; frames: number; items: { text: string; at: number }[] } | null;
  /** The comparison (C6b): two cards, each on its word, and the «≠» on its own. */
  compare: CameraCompareProps | null;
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

/** A big text behind the person. */
export type CameraBehind = {
  text: string;
  from: number;
  frames: number;
  /** The word it is on; null: the text at the start. */
  at: number | null;
  /** Where it starts, from 0 to 1 down. */
  top: number;
  /**
   * The folder with the cut out person, a PNG per frame (`0.png`...). Null: in front (the panel, or
   * a recording that could not be cut out).
   */
  masks: string | null;
};

/** The photo of a card: a photo, or a still of a take (`source`, its frame). */
export type CameraCardImage = {
  kind: "video" | "photo";
  src: string;
  source: number;
  /** Where it is cropped, from 0 to 1 across. */
  x: number;
};
export type CameraCompareProps = {
  from: number;
  frames: number;
  cards: { text: string; at: number; image: CameraCardImage | null }[];
  versusAt: number | null;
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
    | "hookBehind"
    | "style"
    | "logoAt"
    | "signs"
    | "big"
    | "steps"
    | "compare"
    | "mark"
    | "closing"
    | "sound"
    | "color"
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
  const style = plan.style ?? "lively";
  const sober = style === "sober";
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
  const framing = editFraming(edit.format, person.width ?? 0, person.height ?? 0);
  const face =
    framing === "cover"
      ? faceInFrame(
          plan.face ?? DEFAULT_FACE,
          { width: person.width ?? 0, height: person.height ?? 0 },
          EDIT_SIZE[edit.format],
        )
      : null;
  const marked = plan.mark?.box ? plan.mark : null;
  const markFrame = marked ? wordFrame(transcript, pieces, marked.at, "start") : null;
  const covers = placed.flatMap((placed, i) => {
    const asset = usable.find((a) => a.ref === placed.asset);
    const focus = plan.covers[placed.index]?.focus ?? "center";
    if (!asset) return [];
    const size = { width: asset.width ?? 0, height: asset.height ?? 0 };
    // Without a face there is nothing to put on the other side.
    const split = (plan.covers[placed.index]?.split ?? false) && face !== null;
    const framing = split
      ? ("cover" as const)
      : // Two things, one on each side: cropping to the middle would lose both.
        focus === "sides"
        ? ("fit" as const)
        : editFraming(edit.format, size.width, size.height);
    const x = FOCUS_X[focus];
    const cover = plan.covers[placed.index];
    const on =
      marked?.box &&
      cover &&
      marked.at >= cover.first &&
      marked.at <= cover.last &&
      markFrame !== null &&
      markFrame >= placed.from &&
      markFrame < placed.from + placed.frames
        ? markInFrame(marked.box, size, EDIT_SIZE[edit.format], framing, x)
        : null;
    return [
      {
        kind: asset.kind === "photo" ? ("photo" as const) : ("video" as const),
        src: src(asset),
        from: placed.from,
        frames: placed.frames,
        source: Math.round(placed.clipFrom * EDIT_FPS),
        framing,
        x,
        // On its part it does not cross the frame: it lands where it is.
        enter: sober
          ? entrances[i] === "none"
            ? ("none" as const)
            : ("cut" as const)
          : split && entrances[i] === "whip"
            ? ("zoom" as const)
            : (entrances[i] ?? "whip"),
        split,
        size,
        mark: on && markFrame !== null ? { at: markFrame - placed.from, box: on } : null,
      },
    ];
  });
  const logo = usable.find((a) => a.kind === "logo");
  const cardImage = (photo: CameraCardPhoto | null): CameraCardImage | null => {
    const asset = photo ? usable.find((a) => a.ref === photo.asset && a !== person) : undefined;
    if (!photo || !asset || (asset.kind !== "video" && asset.kind !== "photo")) return null;
    return {
      kind: asset.kind,
      src: src(asset),
      source: asset.kind === "video" ? Math.round(photo.second * EDIT_FPS) : 0,
      x: FOCUS_X[photo.focus],
    };
  };
  const logoSrc = logo?.preparedFile ? src(logo) : input.brandLogo;
  const texts = cameraTexts(plan, transcript, pieces, logoSrc, cardImage, {
    covers,
    face,
    format: edit.format,
  });
  // Sober: no word stands out in the captions, nor sounds.
  const words = cameraCaptionWords(plan, transcript, pieces).map((w) =>
    sober ? { ...w, strong: false } : w,
  );
  const sound = cameraSoundOf(plan);
  const uploaded = usable.find((a) => a.kind === "music");
  const make = cameraSoundMake({
    plan,
    transcript,
    pieces,
    covers,
    signs: texts.signs,
    big: texts.behind.filter((b) => b.at !== null),
    steps: texts.steps,
    compare: texts.compare,
    closing: texts.closing,
    strong: words.filter((w) => w.strong).map((w) => w.start),
    frames: pieces.reduce((sum, p) => sum + p.frames, 0) + (texts.closing?.frames ?? 0),
    uploaded: uploaded !== undefined,
  });
  return {
    format: edit.format,
    style,
    sideLogo:
      sober && face && logoSrc
        ? sideLogo(plan, transcript, pieces, texts, covers, face, logoSrc)
        : null,
    color: plan.color && !isNaturalColor(plan.color) ? plan.color : null,
    person: {
      src: src(person),
      framing,
      face,
      voice: null,
      fill: fillOf(
        { width: person.width ?? 0, height: person.height ?? 0 },
        EDIT_SIZE[edit.format],
      ),
    },
    shots: face
      ? openShots(
          cameraShots(
            plan,
            transcript,
            pieces,
            covers.filter((c) => !c.split),
            style,
          ),
          texts.behind,
        )
      : [],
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

/** How long a big word stays (C7): until it is said and a bit more, between these (seconds). */
const CAMERA_BIG_SECONDS = { after: 0.5, least: 1.2, most: 2 } as const;
/** A text behind the person for less than this is not seen: the one at the start goes in front. */
const HOOK_LEAST = EDIT_FPS;
/** How long the end card lasts, in seconds (as in C0). */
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

/** The logo beside the face: only while the person is seen, without another text over them. */
function sideLogo(
  plan: Pick<CameraPlanDoc, "pieces" | "logoAt">,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  texts: Pick<CameraVideoProps, "hook" | "behind" | "signs" | "steps" | "compare">,
  covers: readonly { from: number; frames: number }[],
  face: CameraFace,
  src: string,
): CameraVideoProps["sideLogo"] {
  const at = plan.logoAt ?? null;
  const from =
    at !== null && keptWord(plan, at) ? wordFrame(transcript, pieces, at, "start") : null;
  if (from === null) return null;
  const busy = [
    ...covers,
    ...texts.behind,
    ...texts.signs,
    ...(texts.hook ? [{ from: 0, frames: texts.hook.frames }] : []),
    ...(texts.steps ? [texts.steps] : []),
    ...(texts.compare ? [texts.compare] : []),
  ];
  if (busy.some((b) => from >= b.from && from < b.from + b.frames)) return null;
  const talk = pieces.reduce((sum, piece) => sum + piece.frames, 0);
  const until = Math.min(
    talk,
    from + Math.round(CAMERA_LOGO_SECONDS * EDIT_FPS),
    ...busy.filter((b) => b.from > from).map((b) => b.from),
  );
  return until - from < EDIT_FPS / 2
    ? null
    : { src, from, frames: until - from, side: logoSide(face) };
}

/** How long the comparison stays after its last word (the second thing or the «≠»). */
export const CAMERA_COMPARE_HOLD_SECONDS = 1.6;

/** A span of the timeline that can be cut short. */
type Span = { from: number; until: number };

/**
 * The texts over the video, on the timeline of the cut. The graphics (the steps and the
 * comparison), the signs and the big text at the start go in the same place, up: a graphic that is
 * on screen leaves when the next one comes; a sign while a graphic is there is not drawn, and one
 * before it leaves when it comes, like the big text at the start.
 */
function cameraTexts(
  plan: Pick<
    CameraPlanDoc,
    "pieces" | "hook" | "hookBehind" | "signs" | "big" | "steps" | "compare" | "closing"
  >,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  logo: string | null,
  image: (photo: CameraCardPhoto | null) => CameraCardImage | null,
  picture: {
    covers: readonly { from: number; frames: number }[];
    face: CameraFace | null;
    format: EditFormat;
  },
): Pick<CameraVideoProps, "hook" | "behind" | "signs" | "steps" | "compare" | "closing"> {
  const talk = pieces.reduce((sum, piece) => sum + piece.frames, 0);
  const hold = (seconds: number) => Math.round(seconds * EDIT_FPS);
  const frameOf = (id: number) =>
    keptWord(plan, id) ? wordFrame(transcript, pieces, id, "start") : null;

  const named = placedAt(plan.steps ?? [], plan, transcript, pieces);
  const first = named[0];
  const last = named.at(-1);
  const steps =
    first && last
      ? {
          from: first.from,
          until: Math.min(talk, last.from + hold(CAMERA_STEPS_HOLD_SECONDS)),
          items: named.map((step) => ({ text: step.text, at: step.from })),
        }
      : null;

  let compare: (Span & { cards: CameraCompareProps["cards"]; versusAt: number | null }) | null =
    null;
  if (plan.compare) {
    const { a, b, versus } = plan.compare;
    const [atA, atB] = [frameOf(a.at), frameOf(b.at)];
    const atVersus = versus === null ? null : frameOf(versus);
    if (atA !== null && atB !== null && atB > atA) {
      const versusAt = atVersus !== null && atVersus > atB ? atVersus : null;
      compare = {
        from: atA,
        until: Math.min(talk, Math.max(atB, versusAt ?? 0) + hold(CAMERA_COMPARE_HOLD_SECONDS)),
        cards: [
          { text: a.text, at: atA, image: image(a.photo) },
          { text: b.text, at: atB, image: image(b.photo) },
        ],
        versusAt,
      };
    }
  }

  // The graphics share the place: the one that comes first leaves when the next one comes.
  const graphics: Span[] = [steps, compare]
    .filter((g): g is NonNullable<typeof g> => g !== null)
    .sort((x, y) => x.from - y.from);
  for (const [i, graphic] of graphics.entries()) {
    const next = graphics[i + 1];
    if (next) graphic.until = Math.min(graphic.until, next.from);
  }
  const shows = (g: Span | null) => g !== null && g.until - g.from >= EDIT_FPS / 2;
  const shown = graphics.filter(shows);
  const graphicAfter = (frame: number) => shown.find((g) => g.from >= frame)?.from ?? talk;
  const covered = (frame: number) => shown.some((g) => frame >= g.from && frame < g.until);

  const placed = placedAt(plan.signs ?? [], plan, transcript, pieces)
    .filter((sign) => !covered(sign.from))
    .map(({ text, from }) => ({ text, from }));
  const signs = placed
    .map((sign, i) => {
      // A sign leaves before the next one or a graphic come, and before the talk ends.
      const until = Math.min(placed[i + 1]?.from ?? talk, graphicAfter(sign.from + 1), talk);
      return {
        ...sign,
        frames: Math.min(Math.round(CAMERA_SIGN_SECONDS * EDIT_FPS), until - sign.from),
      };
    })
    .filter((sign) => sign.frames >= EDIT_FPS / 2);
  const hookFrames = Math.min(talk, graphicAfter(0), hold(CAMERA_HOOK_SECONDS));
  const showsHook = Boolean(plan.hook) && hookFrames >= EDIT_FPS / 2;

  // Behind the person: only where the person is seen, and never with another text up there.
  const size = EDIT_SIZE[picture.format];
  const top = (text: string) => bigTop(bigLayout(text, size), headFromFace(picture.face), size);
  const busy = [...picture.covers, ...signs].sort((a, b) => a.from - b.from);
  const busyAt = (frame: number) => busy.some((b) => frame >= b.from && frame < b.from + b.frames);
  const busyAfter = (frame: number) => busy.find((b) => b.from >= frame)?.from ?? talk;
  const behind: CameraBehind[] = [];
  const openFrames = busyAt(0) ? 0 : Math.min(hookFrames, busyAfter(0));
  const hookBehind =
    plan.hook && plan.hookBehind && picture.face && openFrames >= HOOK_LEAST ? plan.hook : null;
  if (hookBehind) {
    behind.push({
      text: hookBehind,
      from: 0,
      frames: openFrames,
      at: null,
      top: top(hookBehind),
      masks: null,
    });
  }
  const bigs = placedAt(plan.big ?? [], plan, transcript, pieces).filter(
    ({ from }) => !(showsHook && from < hookFrames) && !covered(from) && !busyAt(from),
  );
  for (const [i, { text, at, from }] of bigs.entries()) {
    const said = wordFrame(transcript, pieces, at + text.trim().split(/\s+/).length - 1, "end");
    const long = Math.min(
      hold(CAMERA_BIG_SECONDS.most),
      Math.max(
        hold(CAMERA_BIG_SECONDS.least),
        (said ?? from) - from + hold(CAMERA_BIG_SECONDS.after),
      ),
    );
    const until = Math.min(
      from + long,
      bigs[i + 1]?.from ?? talk,
      busyAfter(from),
      graphicAfter(from),
      // Once said, it does not go on over the next piece: it would look like a mistake.
      pieces.find((p) => p.from >= (said ?? from) && p.from > from)?.from ?? talk,
      talk,
    );
    if (until - from < EDIT_FPS / 2) continue;
    behind.push({ text, from, frames: until - from, at, top: top(text), masks: null });
  }
  return {
    hook: showsHook && plan.hook && !hookBehind ? { text: plan.hook, frames: hookFrames } : null,
    behind,
    signs,
    steps:
      steps && shows(steps)
        ? { from: steps.from, frames: steps.until - steps.from, items: steps.items }
        : null,
    compare:
      compare && shows(compare)
        ? {
            from: compare.from,
            frames: compare.until - compare.from,
            cards: compare.cards,
            versusAt: compare.versusAt,
          }
        : null,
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

import type { EditFormat } from "@radev/core";
import { type ColorSettings, isNaturalColor } from "../color";
import { EDIT_FPS, EDIT_SIZE, type EditFraming, editFraming } from "../edits/framing";
import { proxyPath } from "../edits/prepare";
import type { EditPropsAsset } from "../edits/props";
import type { EditCaptions } from "../edits/voice";
import type { EditFont } from "../render/edit-text";
import type { Transcript } from "../transcript";
import { type CameraAccent, cameraAccents } from "./accents";
import { bigTop, fillOf, headFromFace, openShots } from "./big";
import { cutCovers, cutFrames, cutPieces, wordFrame } from "./cut";
import { type CameraCaptionWord, cameraCaptionsOf, cameraCaptionWords } from "./edit";
import { effectCues, placeEffects } from "./effects";
import { type FaceSample, faceOnTrack, smoothTrack } from "./face-track";
import { type GraphicDesign, graphicSpan, type TimedElement, timeElements } from "./graphics";
import {
  type Box,
  type CameraLabelSize,
  hideSaid,
  isFree,
  LABEL_WIDTHS,
  labelBlock,
  labelSpan,
  placeLabel,
} from "./labels";
import { markInFrame } from "./mark";
import {
  CAMERA_TAKES_VOLUME,
  type CameraSoundMake,
  cameraSoundMake,
  cameraSoundOf,
  soundingTexts,
} from "./mix";
import type { CameraMotion } from "./motion";
import { type CameraMovementCue, cameraMovements } from "./movements";
import { moveFeels, moveShots, ROOMY_ZOOM } from "./moves";
import { beforePanel, type DemoSpan, type PanelScene, placeDemos, placePanel } from "./panel";
import type { CameraCardPhoto } from "./photo";
import {
  bigUntil,
  type CameraPlanDoc,
  clearUnderPanel,
  hookFrames,
  keptWord,
  signFrames,
} from "./plan";
import { markedFace, partIndexAt } from "./recordings";
import {
  type CameraFace,
  type CameraShot,
  type CoverEnter,
  cameraMove,
  cameraShots,
  coverEntrances,
  DEFAULT_FACE,
  faceInFrame,
  zoomAt,
} from "./shots";
import { headAt, roomAbove, signTop } from "./signs";
import { CAMERA_LOGO_SECONDS, type CameraStyle, logoSide } from "./style";
import { type CameraTransitionCue, cameraTransitions } from "./transitions";
import {
  behindBlock,
  type CameraType,
  type HookSide,
  hookBlock,
  hookSide,
  sideBlock,
  type TypeBlock,
  typePair,
} from "./type";

// What the on-camera composition gets (ADR 0037, C2). Like `editVideoProps`: the panel's player and
// the render build it the same way, only with other copies of the files.

/** Whoever talks, in one of the recordings. */
export type CameraPerson = {
  /** `edit_assets.id` of the recording. */
  asset: string;
  src: string;
  framing: EditFraming;
  /**
   * Where the face is in the frame (0 to 1), for the camera to move in on it; null when the
   * recording does not fill the frame (then it does not move).
   */
  face: CameraFace | null;
  /**
   * The face all along the recording, in the frame, by the second of the recording (ADR 0053, D2):
   * the camera follows it. None: it was not found, or the operator marked a point.
   */
  track?: FaceSample[];
  /**
   * The voice cleaned for the export (`cameraVoiceFile`), on the recording's timeline, instead of
   * the recording's own sound; null in the panel.
   */
  voice: string | null;
  /** How big the recording is over the frame, for the cut out person to fall on itself (C7). */
  fill: { x: number; y: number };
};

/** The recording that plays on a frame. */
export function personAt(
  props: Pick<CameraVideoProps, "people" | "pieces">,
  frame: number,
): CameraPerson | null {
  const piece = props.pieces.filter((p) => p.from <= frame).at(-1) ?? props.pieces[0];
  return props.people[piece?.person ?? 0] ?? null;
}

/** Where the face is on a frame of the video; null: there the camera does not move. */
export function faceAt(
  props: Pick<CameraVideoProps, "people" | "pieces">,
  frame: number,
): CameraFace | null {
  const person = personAt(props, frame);
  if (!person?.face || !person.track) return person?.face ?? null;
  const piece = props.pieces.filter((p) => p.from <= frame).at(-1) ?? props.pieces[0];
  if (!piece) return person.face;
  // After the talk (the end card) it stays where it ended.
  const since = Math.min(piece.frames - 1, Math.max(0, frame - piece.from));
  return faceOnTrack(person.track, (piece.source + since) / EDIT_FPS) ?? person.face;
}

/**
 * Gives each graphic that is not drawn yet the shape that fits where it goes, as wide as it was
 * asked for: above a head there is often less height than the AI thinks, and a drawing made smaller
 * afterwards is not read. With no room at all, it stays as it was.
 */
export function fitGraphics(input: CameraVideoPropsInput & { plan: CameraPlanDoc }): CameraPlanDoc {
  const { plan } = input;
  const graphics = (plan.graphics ?? []).map((graphic) => {
    if (graphic.design) return graphic;
    const trial: GraphicDesign = { panel: "dark", elements: [] };
    const placed = (ratio: number, width: number) =>
      cameraVideoProps({
        ...input,
        plan: { ...plan, graphics: [{ ...graphic, ratio, width, design: trial }] },
      })?.graphics?.[0];
    for (const width of [graphic.width, 0.75, 0.62]) {
      for (let ratio = graphic.ratio; ratio >= 0.26; ratio -= 0.03) {
        const spot = placed(ratio, width);
        if (spot && spot.width > width - 0.01) return { ...graphic, ratio, width };
      }
    }
    return graphic;
  });
  return { ...plan, graphics };
}

/** A graphic, placed (ADR 0053, D5): `x` and `y`, its center, and `width`, in parts of the frame. */
export type CameraGraphicSpan = {
  at: number;
  from: number;
  frames: number;
  x: number;
  y: number;
  width: number;
  ratio: number;
  panel: GraphicDesign["panel"];
  elements: TimedElement[];
};

/** A free text, placed (ADR 0053, D3): `x` and `y`, its center, from 0 to 1 of the frame. */
export type CameraLabelSpan = {
  text: string;
  from: number;
  frames: number;
  x: number;
  y: number;
  size: CameraLabelSize;
  /** How wide its lines get, in parts of the frame. */
  widest: number;
  /** The word it comes in on. */
  at: number;
};

/** A sign on its word; `top`, from 0 to 1 down the frame, is set with the camera (`signTop`). */
export type CameraSignSpan = { text: string; from: number; frames: number };

export type CameraVideoProps = {
  format: EditFormat;
  style: CameraStyle;
  /** The types of the big texts, the signs and the end card (ADR 0047). */
  type: CameraType;
  /** How they come in (ADR 0048). */
  motion: CameraMotion;
  /** The footage's color (K1); null: as it was filmed. */
  color: ColorSettings | null;
  /** The recordings, in order: usually one (several: C10). */
  people: CameraPerson[];
  /** How close the camera is on the person, from each frame on (C4a). */
  shots: CameraShot[];
  /** The strong effects of the energetic style (ADR 0049); none in the others. */
  accents: CameraAccent[];
  /** The free texts (ADR 0053, D3), over everything else. */
  labels?: CameraLabelSpan[];
  /** The graphics the AI drew (ADR 0053, D5). */
  graphics?: CameraGraphicSpan[];
  /** What happens to the picture around some cuts (ADR 0052); none: plain cuts. */
  transitions?: CameraTransitionCue[];
  /** How the camera keeps moving on each part of the talk (ADR 0052); none: as always. */
  movements?: CameraMovementCue[];
  /** `source`: the frame of its recording, `people[person]`. */
  pieces: { from: number; frames: number; source: number; person: number }[];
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
  /** The big text at the start (C4b); `block`: how it is drawn in a pair of types. */
  hook: {
    text: string;
    frames: number;
    block?: TypeBlock;
    /** Beside a recording that does not fill the frame; none: up, as always. */
    side?: HookSide;
  } | null;
  /**
   * The big words behind the person, and the text at the start if it goes with them (C7).
   */
  behind: CameraBehind[];
  /** The logo beside the face for a moment (C9), on the side with more room. */
  sideLogo: { src: string; from: number; frames: number; side: "left" | "right" } | null;
  /** The signs when the talk counts things, from the word where each point starts. */
  signs: (CameraSignSpan & { top: number })[];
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
  closing: {
    from: number;
    frames: number;
    text: string;
    logo: string | null;
    /** Over the person, in the last seconds of the talk, and not on a card after it (ADR 0054). */
    over?: boolean;
  } | null;
  /** The panel that explains (ADR 0054); none: the person fills the frame all along. */
  panel?: CameraPanelProps | null;
  /** What is said, done on the picture (ADR 0054). */
  demos?: DemoSpan[];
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

/** How long what comes in on the panel stands for what is being said, in frames. */
const PANEL_SAYS_IT = 75;

/** The panel placed: when it is down, and its scenes one after the other. */
export type CameraPanelProps = {
  runs: { from: number; frames: number }[];
  scenes: (Pick<PanelScene, "kind" | "title" | "frame" | "at"> & {
    from: number;
    frames: number;
    items: (Pick<PanelScene["items"][number], "text" | "icon"> & {
      from: number;
      image: CameraCardImage | null;
    })[];
  })[];
  chapters: { from: number; frames: number; text: string }[];
  /**
   * The folder with the person cut out, a PNG per frame of the recording (`panelMask`). Null: not
   * cut out (the editor): the head goes under the panel's edge.
   */
  masks: string | null;
};

/** The cut-out of a frame of a recording, by its asset. */
export const panelMask = (asset: string, source: number) => `${asset}/${source}.png`;

/** A big text behind the person. */
export type CameraBehind = {
  text: string;
  from: number;
  frames: number;
  /** The word it is on; null: the text at the start. */
  at: number | null;
  /** Where it starts, from 0 to 1 down. */
  top: number;
  /** Beside a recording that does not fill the frame, where nobody is cut out. */
  side?: HookSide;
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
  /** How wide it is for its height. */
  ratio?: number;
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
    | "faces"
    | "hook"
    | "hookBehind"
    | "type"
    | "motion"
    | "transition"
    | "movement"
    | "camera"
    | "effects"
    | "labels"
    | "graphics"
    | "panel"
    | "demos"
    | "closingOver"
    | "hookUntil"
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

/** A strong effect closer than this to a transition is not seen for itself. */
const NOT_BOTH = Math.round(0.7 * EDIT_FPS);

/** The player's props, or null if the recording of the cut is not there. */
export function cameraVideoProps(input: CameraVideoPropsInput): CameraVideoProps | null {
  const { edit, transcript } = input;
  let { plan } = input;
  const style = plan.style ?? "lively";
  const sober = style === "sober";
  const type = plan.type ?? "brand";
  const usable = input.assets.filter((a) => a.preparedFile && a.preparedAt && !a.problem);
  // Without its places (a transcript of a single recording), it is the plan's.
  const parts = transcript.parts ?? [{ assetId: plan.assetId, from: 0 }];
  const recordings = parts.map((part) => usable.find((a) => a.id === part.assetId));
  const isRecording = (asset: { id: string }) => parts.some((part) => part.assetId === asset.id);
  const src = (asset: EditPropsAsset) =>
    asset.kind === "video" && input.copies === "editor"
      ? proxyPath(asset.ref)
      : (asset.preparedFile ?? "").replace(`edits/${edit.id}/`, "");

  const pieces = cutPieces(transcript, plan.pieces);
  const placedPieces = pieces.map(({ from, frames, source }) => {
    const person = partIndexAt(parts, source / EDIT_FPS);
    return { from, frames, source: source - (parts[person]?.from ?? 0) * EDIT_FPS, person };
  });
  // One that no piece uses may be gone.
  if (!recordings.some(Boolean) || placedPieces.some((p) => !recordings[p.person])) return null;
  const people = parts.map((part, i): CameraPerson => {
    const asset = recordings[i];
    const size = { width: asset?.width ?? 0, height: asset?.height ?? 0 };
    const framing = editFraming(edit.format, size.width, size.height);
    const marked = markedFace(plan, part.assetId);
    const face = marked ?? DEFAULT_FACE;
    const track =
      !marked && framing === "cover" && asset?.faces?.length
        ? smoothTrack(asset.faces).flatMap((sample): FaceSample[] => {
            const at = faceInFrame(sample, size, EDIT_SIZE[edit.format]);
            return at ? [{ at: sample.at, x: at.x, y: at.y, h: at.h ?? sample.h }] : [];
          })
        : null;
    return {
      asset: part.assetId,
      src: asset ? src(asset) : "",
      framing,
      face: framing === "cover" ? faceInFrame(face, size, EDIT_SIZE[edit.format]) : null,
      ...(track?.length ? { track } : {}),
      voice: null,
      fill: fillOf(size, EDIT_SIZE[edit.format]),
    };
  });
  const personOf = (frame: number) => personAt({ people, pieces: placedPieces }, frame);
  /** One that goes whole has nobody the camera follows, and room at its sides. */
  const sideOf = (frame: number) => {
    const person = personOf(frame);
    const asset = person && recordings[people.indexOf(person)];
    return asset && person.framing === "fit"
      ? hookSide({ width: asset.width ?? 0, height: asset.height ?? 0 }, EDIT_SIZE[edit.format])
      : null;
  };
  const onTime: FaceOnTime = {
    faceAt: (frame) => faceAt({ people, pieces: placedPieces }, frame),
    changeAfter: (frame) =>
      placedPieces.find((p) => p.from > frame && people[p.person] !== personOf(frame))?.from ??
      cutFrames(pieces),
  };
  // The panel (ADR 0054), only over a person who fills a vertical frame. What it covers is not drawn.
  const talk = cutFrames(pieces);
  const canPanel =
    edit.format === "9x16" && placedPieces.every((p) => people[p.person]?.face != null);
  const panel =
    canPanel && plan.panel?.scenes.length
      ? placePanel(plan.panel, transcript, pieces, {
          first: PANEL_FIRST,
          last: plan.closing && plan.closingOver ? talk - CLOSING_OVER_LEAST : talk,
        })
      : null;
  const runs = panel?.runs ?? [];
  const planScenes = plan.panel?.scenes ?? [];
  if (panel && runs.length > 0) {
    const under = runs.flatMap((run) => {
      const inside = panel.scenes
        .filter((s) => s.from >= run.from && s.from < run.from + run.frames)
        .flatMap((s) => planScenes[s.index] ?? []);
      const [first, last] = [inside[0], inside.at(-1)];
      return first && last ? [{ at: first.at, until: last.until }] : [];
    });
    plan = clearUnderPanel(plan, under);
  }
  const clear = <T extends { from: number; frames: number }>(one: T): T[] => {
    const left = beforePanel(runs, one);
    return left && left.frames > 0 ? [left] : [];
  };
  const clips = usable
    .filter((a) => !isRecording(a) && (a.kind === "video" || a.kind === "photo"))
    .map((a) => ({ ref: a.ref, seconds: a.kind === "video" ? a.seconds : null }));
  const placed = cutCovers(plan, transcript, pieces, clips).filter((c) => c.frames > 0);
  // With the effects in the AI's hands, a take comes in with a plain cut unless one was asked for.
  const entrances = coverEntrances(placed).map((enter) =>
    plan.effects && enter !== "none" ? ("cut" as const) : enter,
  );
  /** In split screen there is a face to put on the other side all along. */
  const facesAll = (span: { from: number; frames: number }) =>
    placedPieces
      .filter((p) => p.from < span.from + span.frames && p.from + p.frames > span.from)
      .every((p) => people[p.person]?.face);
  const marked = plan.mark?.box ? plan.mark : null;
  const markFrame = marked ? wordFrame(transcript, pieces, marked.at, "start") : null;
  const entered = placed.flatMap(clear).flatMap((placed, i) => {
    const asset = usable.find((a) => a.ref === placed.asset);
    const focus = plan.covers[placed.index]?.focus ?? "center";
    if (!asset) return [];
    const size = { width: asset.width ?? 0, height: asset.height ?? 0 };
    // Without a face there is nothing to put on the other side.
    const split = (plan.covers[placed.index]?.split ?? false) && facesAll(placed);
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
    const asset = photo ? usable.find((a) => a.ref === photo.asset && !isRecording(a)) : undefined;
    if (!photo || !asset || (asset.kind !== "video" && asset.kind !== "photo")) return null;
    return {
      kind: asset.kind,
      src: src(asset),
      source: asset.kind === "video" ? Math.round(photo.second * EDIT_FPS) : 0,
      x: FOCUS_X[photo.focus],
      ...(asset.width && asset.height ? { ratio: asset.width / asset.height } : {}),
    };
  };
  const logoSrc = logo?.preparedFile ? src(logo) : input.brandLogo;
  const placedTexts = cameraTexts(plan, transcript, pieces, logoSrc, cardImage, {
    covers: entered,
    runs,
    ...onTime,
    format: edit.format,
    type,
  });
  const shorter = <T extends { from: number; frames: number }>(one: T | null): T | null =>
    one && (clear(one)[0] ?? null);
  const { hook: opening } = placedTexts;
  const texts = {
    ...placedTexts,
    hook: opening && {
      ...opening,
      frames: Math.min(opening.frames, runs[0]?.from ?? opening.frames),
    },
    signs: placedTexts.signs.flatMap(clear),
    steps: shorter(placedTexts.steps),
    compare: shorter(placedTexts.compare),
    behind: placedTexts.behind.map((text) => {
      const beside = sideOf(text.from);
      return beside ? { ...text, side: beside } : text;
    }),
  };
  // Sober: no word stands out in the captions, nor sounds.
  const spoken = cameraCaptionWords(plan, transcript, pieces).map((w) =>
    sober ? { ...w, strong: false } : w,
  );
  // What a big text says is not repeated in the captions (ADR 0053, D3); cuts from before, as they were.
  const shown = plan.labels
    ? hideSaid(spoken, [
        ...texts.behind,
        ...(texts.hook ? [{ text: texts.hook.text, from: 0, frames: texts.hook.frames }] : []),
        ...(plan.labels ?? []).flatMap((label) => {
          const span = labelSpan(label, transcript, pieces);
          return span ? [{ text: label.text, ...span }] : [];
        }),
      ])
    : spoken;
  // Nor where the panel already says it, nor under the phrase at the end.
  const { closing } = texts;
  const quiet = [
    ...(panel?.scenes ?? [])
      .filter((s) => !planScenes[s.index]?.captions)
      .flatMap((s) => {
        // While nothing new comes in, the panel no longer says what is heard: they come back.
        const end = s.from + s.frames;
        return [s.from, ...s.items.map((item) => item.at)].map((from) => ({
          from,
          frames: Math.min(end - from, PANEL_SAYS_IT),
        }));
      }),
    ...(closing?.over ? [closing] : []),
  ];
  const words = shown.map((w) => {
    const at = Math.round(w.start * EDIT_FPS);
    return quiet.some((q) => at >= q.from && at < q.from + q.frames) ? { ...w, hidden: true } : w;
  });
  const demos = placeDemos(plan.demos ?? [], transcript, pieces);
  const panelProps: CameraPanelProps | null =
    panel && runs.length > 0
      ? {
          runs,
          scenes: panel.scenes.flatMap(({ index, from, frames, items }) => {
            const scene = planScenes[index];
            if (!scene) return [];
            const { kind, title, frame, at } = scene;
            return [
              {
                kind,
                title,
                frame,
                at,
                from,
                frames,
                items: items.flatMap((item) => {
                  const said = scene.items[item.index];
                  return said
                    ? [
                        {
                          text: said.text,
                          icon: said.icon,
                          from: item.at,
                          image: cardImage(said.photo),
                        },
                      ]
                    : [];
                }),
              },
            ];
          }),
          chapters: panel.chapters,
          masks: null,
        }
      : null;
  const sound = cameraSoundOf(plan);
  const uploaded = usable.find((a) => a.kind === "music");
  const logoAt =
    sober && logoSrc && plan.logoAt != null
      ? wordFrame(transcript, pieces, plan.logoAt, "start")
      : null;
  const logoSpan =
    logoAt === null ? [] : [{ from: logoAt, frames: CAMERA_LOGO_SECONDS * EDIT_FPS }];
  const chosen = plan.effects
    ? effectCues(
        placeEffects(plan.effects, {
          transcript,
          pieces,
          covers: placed.flatMap((c) => {
            const cover = plan.covers[c.index];
            const split = (cover?.split ?? false) && facesAll(c);
            return cover ? [{ ...c, split, first: cover.first, last: cover.last }] : [];
          }),
          still: [...texts.behind, ...logoSpan],
        }).placed,
      )
    : null;
  const allTransitions = chosen
    ? chosen.transitions
    : plan.transition && plan.transition !== "none"
      ? cameraTransitions({
          kind: plan.transition,
          style,
          pieces: placedPieces,
          covers: entered,
          still: [...texts.behind, ...logoSpan],
          talk: cutFrames(pieces),
        })
      : [];
  const inPanel = (frame: number) =>
    runs.some((r) => frame >= r.from - 4 && frame < r.from + r.frames);
  const transitions = allTransitions.filter((t) => !inPanel(t.at));
  // One that comes in with the transition has no entrance of its own.
  const covers = entered.map((cover) =>
    transitions.some((t) => t.at === cover.from) ? { ...cover, enter: "cut" as const } : cover,
  );
  const decided = people.some((p) => p.face) ? plan.camera : undefined;
  const faceHeight = (frame: number) => onTime.faceAt(frame)?.h ?? null;
  const moves = decided
    ? moveShots(decided, transcript, pieces, {
        faceHeight,
        changeAfter: onTime.changeAfter,
        pointAt: (point, frame) => {
          const person = personOf(frame);
          const asset = person && recordings[people.indexOf(person)];
          const size = { width: asset?.width ?? 0, height: asset?.height ?? 0 };
          return faceInFrame(point, size, EDIT_SIZE[edit.format]);
        },
      })
    : people.some((p) => p.face)
      ? cameraShots(
          plan,
          transcript,
          pieces,
          covers.filter((c) => !c.split),
          style,
          faceHeight,
        )
      : [];
  const stillFor = [
    ...texts.behind,
    ...texts.signs,
    ...(texts.hook ? [{ from: 0, frames: texts.hook.frames }] : []),
    ...logoSpan,
    ...covers.filter((c) => c.split),
    ...runs,
  ];
  // The AI already leaves room for the big words; it only opens where a change by hand took it.
  const shots = decided
    ? openShots(
        moves,
        texts.behind.filter((b) =>
          [b.from, b.from + b.frames - 1, ...moves.map((s) => s.at)].some(
            (f) => f >= b.from && f < b.from + b.frames && zoomAt(moves, f, 1) > ROOMY_ZOOM,
          ),
        ),
      ).map((shot) => (shot.over === undefined ? { ...shot, over: shot.soft ? 12 : 0 } : shot))
    : openShots(moves, texts.behind);
  const movements = decided
    ? moveFeels(shots, stillFor, cutFrames(pieces))
    : plan.movement && plan.movement !== "none" && moves.length > 0
      ? cameraMovements({
          kind: plan.movement,
          style,
          pieces: placedPieces,
          shots,
          still: stillFor,
        })
      : [];
  const allAccents = chosen
    ? // Without anybody the camera follows, only the light is drawn.
      chosen.accents.filter((a) => a.kind === "leak" || moves.length > 0)
    : style === "energetic" && moves.length > 0
      ? cameraAccents({
          // The video's transition takes the place of the style's own sweep.
          pieces: transitions.length > 0 ? [] : pieces,
          covers,
          big: texts.behind,
          strong: (decided ? [] : moves).filter((shot) => shot.soft).map((shot) => shot.at),
          talk: cutFrames(pieces),
        }).filter((a) => transitions.every((t) => Math.abs(t.at - a.at) >= NOT_BOTH))
      : [];
  const accents = allAccents.filter((a) => !inPanel(a.at));
  const make = cameraSoundMake({
    plan,
    transcript,
    pieces,
    covers,
    accents,
    transitions,
    decided: chosen !== null,
    labels: [
      ...(plan.labels ?? []).flatMap((l) => labelSpan(l, transcript, pieces) ?? []),
      ...(plan.graphics ?? []).flatMap((g) =>
        g.design ? (graphicSpan(g, transcript, pieces) ?? []) : [],
      ),
    ],
    texts: soundingTexts(texts),
    motion: plan.motion,
    signs: texts.signs,
    big: texts.behind.filter((b) => b.at !== null),
    steps: texts.steps,
    compare: texts.compare,
    closing: texts.closing,
    panel: panelProps && {
      runs,
      entrances: panelProps.scenes.flatMap((s) => s.items.map((item) => item.from)),
    },
    demos,
    strong: shown
      .filter((w) => w.strong && !inPanel(Math.round(w.start * EDIT_FPS)))
      .map((w) => w.start),
    frames: talk + (closing && !closing.over ? closing.frames : 0),
    uploaded: uploaded !== undefined,
  });
  const captions = cameraCaptionsOf(plan, edit.format);
  const signs = texts.signs.map((sign) => ({
    ...sign,
    top: signTop(sign, {
      format: edit.format,
      shots,
      covers,
      faceAt: onTime.faceAt,
      markedAt: (frame) =>
        Boolean(personOf(frame)?.track ?? markedFace(plan, personOf(frame)?.asset ?? "")),
      captions,
      type,
    }),
  }));
  /** What a text or a graphic cannot cover while it is there: the head, the captions, the texts. */
  function busyWhile(span: { from: number; frames: number }): Box[] {
    const size = EDIT_SIZE[edit.format];
    const unit = Math.min(size.width, size.height) / 1080;
    const scene = { format: edit.format, shots, covers, faceAt: onTime.faceAt };
    const end = span.from + span.frames;
    const during = (s: { from: number; frames: number }) =>
      s.from < end && s.from + s.frames > span.from;
    const busy: Box[] = [];
    for (let at = span.from; at < end; at += 6) {
      const head = headAt(scene, at, unit);
      if (head)
        busy.push({
          left: head.left / size.width,
          right: head.right / size.width,
          top: head.top / size.height,
          bottom: head.bottom / size.height,
        });
    }
    if (captions.show) {
      busy.push({ left: 0, right: 1, top: captions.y - 0.05, bottom: captions.y + 0.06 });
    }
    for (const big of texts.behind.filter(during)) {
      const tall = behindBlock(big.text, type, size).height / size.height;
      busy.push({ left: 0, right: 1, top: big.top, bottom: big.top + tall });
    }
    for (const sign of signs.filter(during)) {
      busy.push({ left: 0, right: 0.92, top: sign.top, bottom: sign.top + 0.07 });
    }
    return busy;
  }
  function graphicBox(graphic: CameraGraphicSpan): Box {
    const size = EDIT_SIZE[edit.format];
    const w = graphic.width / 2;
    const h = (graphic.width * graphic.ratio * size.width) / size.height / 2;
    return { left: graphic.x - w, right: graphic.x + w, top: graphic.y - h, bottom: graphic.y + h };
  }
  /** The graphics where they were asked for, smaller if there is no room; with none, not seen. */
  function placedGraphics(): CameraGraphicSpan[] {
    const size = EDIT_SIZE[edit.format];
    return (plan.graphics ?? []).flatMap((graphic) => {
      const span = graphicSpan(graphic, transcript, pieces);
      if (!span || !graphic.design) return [];
      const busy = busyWhile(span);
      const { ratio, design } = graphic;
      for (const smaller of [1, 0.9, 0.8, 0.7]) {
        const width = graphic.width * smaller;
        const block = { width, height: (width * ratio * size.width) / size.height };
        const center = placeLabel(graphic, block, busy);
        if (!isFree(center, block, busy)) continue;
        const elements = timeElements(design, span, transcript, pieces);
        const { at } = graphic;
        return [{ at, ...span, ...center, width, ratio, panel: design.panel, elements }];
      }
      return [];
    });
  }
  /** The free texts where they were asked for, or as close as there is room. */
  function placedLabels(): CameraLabelSpan[] {
    const size = EDIT_SIZE[edit.format];
    const placed: (CameraLabelSpan & { box: Box })[] = [];
    for (const label of plan.labels ?? []) {
      const span = labelSpan(label, transcript, pieces);
      if (!span) continue;
      const during = (l: { from: number; frames: number }) =>
        l.from < span.from + span.frames && l.from + l.frames > span.from;
      const busy: Box[] = [
        ...busyWhile(span),
        ...graphics.filter(during).map(graphicBox),
        ...placed.filter(during).map((l) => l.box),
      ];
      const wanted = onScreen(label, span.from + Math.min(18, span.frames >> 1));
      // In more lines, if that leaves it closer to where it was asked for.
      const [first, ...narrower] = LABEL_WIDTHS.map((widest) => {
        const block = labelBlock(label, type, size, widest);
        const part = { width: block.width / size.width, height: block.height / size.height };
        const center = placeLabel(wanted, part, busy);
        return { widest, part, center, far: Math.hypot(center.x - wanted.x, center.y - wanted.y) };
      });
      if (!first) continue;
      const { widest, part, center } = narrower.reduce(
        (best, next) => (next.far < best.far - 0.04 ? next : best),
        first,
      );
      placed.push({
        text: label.text,
        at: label.at,
        size: label.size,
        widest,
        ...span,
        ...center,
        box: {
          left: center.x - part.width / 2,
          right: center.x + part.width / 2,
          top: center.y - part.height / 2,
          bottom: center.y + part.height / 2,
        },
      });
    }
    return placed.map(({ box: _box, ...label }) => label);
  }
  /** A point of the recording, where the camera has it on that frame. */
  function onScreen(point: { x: number; y: number }, frame: number): { x: number; y: number } {
    const size = EDIT_SIZE[edit.format];
    const person = personOf(frame);
    const asset = person && recordings[people.indexOf(person)];
    const video = { width: asset?.width ?? 0, height: asset?.height ?? 0 };
    const face = onTime.faceAt(frame);
    const at = faceInFrame(point, video, size);
    // Under a take or in a recording that goes whole, the place is the frame's.
    if (!face || !at || covers.some((c) => frame >= c.from && frame < c.from + c.frames))
      return point;
    const zoom = Math.max(1, zoomAt(shots, frame, 1));
    const move = cameraMove(shots, frame, face, zoom, size);
    return { x: at.x * zoom + move.x / size.width, y: at.y * zoom + move.y / size.height };
  }
  const pair = typePair(type);
  const side = sideOf(0);
  const hook = texts.hook && {
    ...texts.hook,
    ...(side && { side }),
    ...(pair && {
      block: side
        ? sideBlock(texts.hook.text, pair, side, EDIT_SIZE[edit.format])
        : hookBlock(
            texts.hook.text,
            pair,
            roomAbove(
              { from: 0, frames: texts.hook.frames },
              { format: edit.format, shots, covers, faceAt: onTime.faceAt },
            ),
            EDIT_SIZE[edit.format],
          ),
    }),
  };
  const graphics = placedGraphics().flatMap(clear);
  const labels = placedLabels().flatMap(clear);
  return {
    format: edit.format,
    style,
    type,
    motion: plan.motion ?? "jump",
    sideLogo:
      sober && logoSrc
        ? sideLogo(plan, transcript, pieces, { ...texts, signs }, covers, onTime, logoSrc)
        : null,
    color: plan.color && !isNaturalColor(plan.color) ? plan.color : null,
    people,
    shots,
    accents,
    transitions,
    labels,
    graphics,
    movements: movements.flatMap(clear),
    ...texts,
    panel: panelProps,
    demos,
    hook,
    signs,
    pieces: placedPieces,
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
      settings: captions,
      words,
    },
    accent: input.brand.accent,
    font: input.brand.font,
    base: input.base,
  };
}
export type { EditFont } from "../render/edit-text";

/** A text behind the person for less than this is not seen: the one at the start goes in front. */
const HOOK_LEAST = EDIT_FPS;
/** The panel never comes before this: the person says what it is about first. */
const PANEL_FIRST = EDIT_FPS;
/** The phrase at the end, over the person: its time, and the least left without the panel for it. */
const CLOSING_OVER = Math.round(2.6 * EDIT_FPS);
const CLOSING_OVER_LEAST = Math.round(1.6 * EDIT_FPS);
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

/**
 * Where the face is on each frame of the video, and the first frame after one with another
 * recording: nothing that follows a face goes past it.
 */
type FaceOnTime = {
  faceAt: (frame: number) => CameraFace | null;
  changeAfter: (frame: number) => number;
};

/** The logo beside the face: only while the person is seen, without another text over them. */
function sideLogo(
  plan: Pick<CameraPlanDoc, "pieces" | "logoAt">,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  texts: Pick<CameraVideoProps, "hook" | "behind" | "signs" | "steps" | "compare">,
  covers: readonly { from: number; frames: number }[],
  { faceAt, changeAfter }: FaceOnTime,
  src: string,
): CameraVideoProps["sideLogo"] {
  const at = plan.logoAt ?? null;
  const from =
    at !== null && keptWord(plan, at) ? wordFrame(transcript, pieces, at, "start") : null;
  const face = from === null ? null : faceAt(from);
  if (from === null || !face) return null;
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
    changeAfter(from),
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
    | "pieces"
    | "hook"
    | "hookBehind"
    | "hookUntil"
    | "signs"
    | "big"
    | "steps"
    | "compare"
    | "closing"
    | "closingOver"
  >,
  transcript: Transcript,
  pieces: ReturnType<typeof cutPieces>,
  logo: string | null,
  image: (photo: CameraCardPhoto | null) => CameraCardImage | null,
  picture: {
    covers: readonly { from: number; frames: number }[];
    /** When the panel is down. */
    runs: readonly { from: number; frames: number }[];
    format: EditFormat;
    type: CameraType;
  } & FaceOnTime,
): Pick<CameraVideoProps, "hook" | "behind" | "steps" | "compare" | "closing"> & {
  signs: CameraSignSpan[];
} {
  const end = pieces.reduce((sum, piece) => sum + piece.frames, 0);
  const closing = closingSpan(plan, end, picture.runs);
  // Nothing else is there with the phrase at the end.
  const talk = closing?.over ? closing.from : end;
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
    .map(({ text, from, until }) => ({
      text,
      from,
      long: signFrames({ until }, from, transcript, pieces),
    }));
  const signs = placed
    .map(({ long, ...sign }, i) => {
      // A sign leaves before the next one or a graphic come, and before the talk ends.
      const until = Math.min(placed[i + 1]?.from ?? talk, graphicAfter(sign.from + 1), talk);
      return {
        ...sign,
        frames: Math.min(long, until - sign.from),
      };
    })
    .filter((sign) => sign.frames >= EDIT_FPS / 2);
  const opening = Math.min(talk, graphicAfter(0), hookFrames(plan, transcript, pieces));
  const showsHook = Boolean(plan.hook) && opening >= EDIT_FPS / 2;

  // Behind the person: only where the person is seen, and never with another text up there.
  const size = EDIT_SIZE[picture.format];
  const top = (text: string, from: number) =>
    bigTop(behindBlock(text, picture.type, size), headFromFace(picture.faceAt(from)), size);
  const busy = [...picture.covers, ...picture.runs, ...signs].sort((a, b) => a.from - b.from);
  const busyAt = (frame: number) => busy.some((b) => frame >= b.from && frame < b.from + b.frames);
  const busyAfter = (frame: number) => busy.find((b) => b.from >= frame)?.from ?? talk;
  const behind: CameraBehind[] = [];
  const openFrames = busyAt(0) ? 0 : Math.min(opening, busyAfter(0), picture.changeAfter(0));
  const hookBehind =
    plan.hook && plan.hookBehind && picture.faceAt(0) && openFrames >= HOOK_LEAST
      ? plan.hook
      : null;
  if (hookBehind) {
    behind.push({
      text: hookBehind,
      from: 0,
      frames: openFrames,
      at: null,
      top: top(hookBehind, 0),
      masks: null,
    });
  }
  const bigs = placedAt(plan.big ?? [], plan, transcript, pieces).filter(
    ({ from }) => !(showsHook && from < opening) && !covered(from) && !busyAt(from),
  );
  for (const [i, { text, at, from, until: last }] of bigs.entries()) {
    const until = Math.min(
      bigUntil(transcript, pieces, { at, text, until: last }, from),
      bigs[i + 1]?.from ?? talk,
      busyAfter(from),
      graphicAfter(from),
      picture.changeAfter(from),
      talk,
    );
    if (until - from < EDIT_FPS / 2) continue;
    behind.push({ text, from, frames: until - from, at, top: top(text, from), masks: null });
  }
  return {
    hook: showsHook && plan.hook && !hookBehind ? { text: plan.hook, frames: opening } : null,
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
    closing: plan.closing && closing ? { ...closing, text: plan.closing, logo } : null,
  };
}

/** When the phrase at the end is seen: over the last seconds of the talk, or on a card after it. */
function closingSpan(
  plan: Pick<CameraPlanDoc, "closing" | "closingOver">,
  talk: number,
  runs: readonly { from: number; frames: number }[],
): { from: number; frames: number; over?: boolean } | null {
  if (!plan.closing) return null;
  if (!plan.closingOver) {
    return { from: talk, frames: Math.round(CAMERA_CLOSING_SECONDS * EDIT_FPS) };
  }
  const panel = runs.at(-1);
  const from = Math.max(0, talk - CLOSING_OVER, panel ? panel.from + panel.frames : 0);
  return { from, frames: talk - from, over: true };
}

/** How long the video is: the talk and, after it, the end card. */
export const cameraVideoFrames = (props: Pick<CameraVideoProps, "pieces" | "closing">) =>
  props.pieces.reduce((sum, piece) => sum + piece.frames, 0) +
  (props.closing && !props.closing.over ? props.closing.frames : 0);

/** The props with the files of the sound: the code's (the panel's or the worker's) and the clean voice. */
export function withCameraSound(
  props: CameraVideoProps,
  /** `voices`: one per recording, null for the ones no piece uses. */
  files: { music: string | null; effects: string | null; voices?: readonly (string | null)[] },
): CameraVideoProps {
  const { music } = props.sound;
  return {
    ...props,
    people: props.people.map((p, i) => ({ ...p, voice: files.voices?.[i] ?? p.voice })),
    sound: {
      ...props.sound,
      music: music && !music.uploaded ? { ...music, src: files.music } : music,
      effects: props.sound.make.effects ? files.effects : null,
    },
  };
}
